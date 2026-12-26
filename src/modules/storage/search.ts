import "server-only";
import type { PipelineStage, Types } from "mongoose";
import { connectDB } from "@/lib/db";
import { nairaToKobo } from "@/lib/money";
import { escapeRegex } from "@/lib/utils";
import { availabilityByPlan } from "@/modules/booking/availability";
import { bookingEndDate, lagosToday, parseDateOnly, addDays, MAX_ADVANCE_DAYS, toDateOnly } from "@/modules/booking/dates";
import { ProviderProfile } from "@/modules/provider/model";
import { PricingPlan, StorageListing, StorageLocation } from "./model";
import { DURATION_UNITS, NIGERIAN_STATES, PRICING_MODELS, SPACE_TYPES, STORAGE_CATEGORIES, type DurationUnit } from "./constants";

export const SORTS = ["recommended", "price_asc", "price_desc", "rating", "newest"] as const;
export type SearchSort = (typeof SORTS)[number];
export const PAGE_SIZE = 12;
/** Most listings considered per search before capacity filtering and paging. */
const CANDIDATE_LIMIT = 300;

export type SearchFilters = {
  q?: string;
  location?: string;
  state?: string;
  category?: (typeof STORAGE_CATEGORIES)[number];
  model?: (typeof PRICING_MODELS)[number];
  space?: (typeof SPACE_TYPES)[number];
  duration?: DurationUnit;
  minPriceKobo?: number;
  maxPriceKobo?: number;
  providerType?: "individual" | "business";
  pickup?: boolean;
  /** Minimum average rating (listings with at least one review). */
  minRating?: (typeof MIN_RATINGS)[number];
  units: number;
  from: string; // YYYY-MM-DD
  sort: SearchSort;
  page: number;
};

export const MIN_RATINGS = ["3", "4", "4.5"] as const;

type Raw = Record<string, string | string[] | undefined>;
const str = (v: string | string[] | undefined, max = 100) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
function pick<T extends string>(v: string | string[] | undefined, allowed: readonly T[]): T | undefined {
  const s = str(v);
  return s && (allowed as readonly string[]).includes(s) ? (s as T) : undefined;
}
function kobo(v: string | string[] | undefined) {
  const s = str(v, 20);
  if (!s) return undefined;
  try {
    return nairaToKobo(s);
  } catch {
    return undefined;
  }
}

/** Tolerant parsing of URL search params: anything invalid is ignored, never trusted. */
export function parseSearchFilters(raw: Raw): SearchFilters {
  const today = lagosToday();
  const fromDate = parseDateOnly(str(raw.from, 10) ?? "");
  const from = fromDate && fromDate >= today && fromDate <= addDays(today, MAX_ADVANCE_DAYS) ? fromDate : today;
  const units = Number(str(raw.units, 5));
  const page = Number(str(raw.page, 5));
  let minPriceKobo = kobo(raw.minPrice);
  let maxPriceKobo = kobo(raw.maxPrice);
  if (minPriceKobo != null && maxPriceKobo != null && minPriceKobo > maxPriceKobo) [minPriceKobo, maxPriceKobo] = [maxPriceKobo, minPriceKobo];
  return {
    q: str(raw.q),
    location: str(raw.location),
    state: pick(raw.state, NIGERIAN_STATES),
    category: pick(raw.category, STORAGE_CATEGORIES),
    model: pick(raw.model, PRICING_MODELS),
    space: pick(raw.space, SPACE_TYPES),
    duration: pick(raw.duration, DURATION_UNITS),
    minPriceKobo,
    maxPriceKobo,
    providerType: pick(raw.providerType, ["individual", "business"] as const),
    pickup: str(raw.pickup) === "1" || undefined,
    minRating: pick(raw.rating, MIN_RATINGS),
    units: Number.isInteger(units) && units >= 1 && units <= 1000 ? units : 1,
    from: toDateOnly(from),
    sort: pick(raw.sort, SORTS) ?? "recommended",
    page: Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1,
  };
}

const PRICE_FIELD: Record<DurationUnit, string> = { daily: "minDailyKobo", weekly: "minWeeklyKobo", monthly: "minMonthlyKobo" };

export type SearchResult = {
  id: string;
  slug: string;
  title: string;
  photoUrl?: string;
  providerName: string;
  providerType: "individual" | "business";
  area: string;
  city: string;
  state: string;
  nearbyUniversity?: string;
  pricingModel: "item" | "space";
  spaceType?: "shared" | "private";
  categories: string[];
  pickupAvailable: boolean;
  minDailyKobo?: number;
  minWeeklyKobo?: number;
  minMonthlyKobo?: number;
  totalUnits: number;
  availableUnits: number;
  ratingAverage: number;
  ratingCount: number;
  /**
   * [lng, lat] rounded to 2 decimal places (about 1 km), for the search map. The exact
   * location is private until a booking is made, like the street address.
   */
  approxLngLat?: [number, number];
};

type Candidate = {
  _id: Types.ObjectId;
  slug: string;
  title: string;
  photos?: { url: string }[];
  pricingModel: "item" | "space";
  spaceType?: "shared" | "private";
  categories: string[];
  pickupAvailable?: boolean;
  minDailyKobo?: number;
  minWeeklyKobo?: number;
  minMonthlyKobo?: number;
  totalUnits: number;
  ratingAverage?: number;
  ratingCount?: number;
  providerType: "individual" | "business";
  provider: { displayName: string };
  location: { area: string; city: string; state: string; nearbyUniversity?: string; geo?: { coordinates?: number[] } };
};

const approx = (v: number) => Math.round(v * 100) / 100;
function approximate(geo?: { coordinates?: number[] }): [number, number] | undefined {
  const [lng, lat] = geo?.coordinates ?? [];
  if (typeof lng !== "number" || typeof lat !== "number" || !Number.isFinite(lng) || !Number.isFinite(lat)) return undefined;
  return [approx(lng), approx(lat)];
}

/**
 * Public marketplace search. Only approved listings of approved providers at
 * active locations are returned, and listings without free capacity for the
 * requested window are filtered out.
 */
export async function searchListings(filters: SearchFilters, pageSize = PAGE_SIZE) {
  await connectDB();
  const match: Record<string, unknown> = { status: "approved", totalUnits: { $gt: 0 } };
  if (filters.state) match.searchState = filters.state.toLowerCase();
  if (filters.category) match.categories = filters.category;
  if (filters.model) match.pricingModel = filters.model;
  if (filters.space) Object.assign(match, { pricingModel: "space", spaceType: filters.space });
  if (filters.providerType) match.providerType = filters.providerType;
  if (filters.pickup) match.pickupAvailable = true;
  if (filters.minRating) Object.assign(match, { ratingCount: { $gt: 0 }, ratingAverage: { $gte: Number(filters.minRating) } });
  const priceUnit: DurationUnit = filters.duration ?? "monthly";
  const priceField = PRICE_FIELD[priceUnit];
  if (filters.duration || filters.minPriceKobo != null || filters.maxPriceKobo != null) {
    match[priceField] = {
      $ne: null,
      ...(filters.minPriceKobo != null ? { $gte: filters.minPriceKobo } : {}),
      ...(filters.maxPriceKobo != null ? { $lte: filters.maxPriceKobo } : {}),
    };
  }

  const pipeline: PipelineStage[] = [];
  if (filters.q) pipeline.push({ $match: { $text: { $search: filters.q }, ...match } }, { $addFields: { score: { $meta: "textScore" } } });
  else pipeline.push({ $match: match });

  pipeline.push(
    { $lookup: { from: ProviderProfile.collection.name, localField: "provider", foreignField: "_id", as: "provider", pipeline: [{ $project: { status: 1, displayName: 1 } }] } },
    { $unwind: "$provider" },
    { $lookup: { from: StorageLocation.collection.name, localField: "location", foreignField: "_id", as: "location", pipeline: [{ $project: { isActive: 1, area: 1, city: 1, state: 1, nearbyUniversity: 1, landmark: 1, name: 1, geo: 1 } }] } },
    { $unwind: "$location" },
    { $match: { "provider.status": "approved", "location.isActive": true } },
  );
  if (filters.location) {
    const rx = new RegExp(escapeRegex(filters.location), "i");
    pipeline.push({ $match: { $or: [{ searchArea: rx }, { searchCity: rx }, { searchState: rx }, { "location.nearbyUniversity": rx }, { "location.landmark": rx }, { "location.name": rx }] } });
  }

  const sortStage: Record<SearchSort, Record<string, 1 | -1 | { $meta: "textScore" }>> = {
    recommended: filters.q ? { score: { $meta: "textScore" }, ratingAverage: -1, _id: -1 } : { ratingAverage: -1, ratingCount: -1, reviewedAt: -1, _id: -1 },
    price_asc: { sortPrice: 1, _id: -1 },
    price_desc: { sortPrice: -1, _id: -1 },
    rating: { ratingAverage: -1, ratingCount: -1, _id: -1 },
    newest: { reviewedAt: -1, _id: -1 },
  };
  if (filters.sort === "price_asc" || filters.sort === "price_desc") {
    // Listings without a price for the chosen unit sort last either way.
    const missing = filters.sort === "price_asc" ? Number.MAX_SAFE_INTEGER : -1;
    pipeline.push({ $addFields: { sortPrice: { $ifNull: [`$${priceField}`, missing] } } });
  }
  pipeline.push(
    { $sort: sortStage[filters.sort] as Record<string, 1 | -1> },
    { $limit: CANDIDATE_LIMIT },
    {
      $project: {
        slug: 1, title: 1, photos: { $slice: ["$photos", 1] }, pricingModel: 1, spaceType: 1, categories: 1, pickupAvailable: 1,
        minDailyKobo: 1, minWeeklyKobo: 1, minMonthlyKobo: 1, totalUnits: 1, ratingAverage: 1, ratingCount: 1, providerType: 1,
        "provider.displayName": 1, "location.area": 1, "location.city": 1, "location.state": 1, "location.nearbyUniversity": 1, "location.geo": 1,
      },
    },
  );
  const candidates = await StorageListing.aggregate<Candidate>(pipeline);

  // Free capacity for the window starting at `from` and lasting one of the chosen unit.
  const start = parseDateOnly(filters.from)!;
  const end = bookingEndDate(start, filters.duration ?? "daily", 1);
  const plans = await PricingPlan.find({ listing: { $in: candidates.map((c) => c._id) }, isActive: true }).select("_id listing totalUnits").lean();
  const available = await availabilityByPlan(plans, start, end);
  const freeByListing = new Map<string, number>();
  for (const p of plans) {
    const key = p.listing.toString();
    freeByListing.set(key, (freeByListing.get(key) ?? 0) + (available.get(p._id.toString()) ?? 0));
  }

  const results: SearchResult[] = candidates
    .map((c) => ({
      id: c._id.toString(),
      slug: c.slug,
      title: c.title,
      photoUrl: c.photos?.[0]?.url,
      providerName: c.provider.displayName,
      providerType: c.providerType,
      area: c.location.area,
      city: c.location.city,
      state: c.location.state,
      nearbyUniversity: c.location.nearbyUniversity,
      pricingModel: c.pricingModel,
      spaceType: c.spaceType,
      categories: c.categories,
      pickupAvailable: !!c.pickupAvailable,
      minDailyKobo: c.minDailyKobo ?? undefined,
      minWeeklyKobo: c.minWeeklyKobo ?? undefined,
      minMonthlyKobo: c.minMonthlyKobo ?? undefined,
      totalUnits: c.totalUnits,
      availableUnits: freeByListing.get(c._id.toString()) ?? 0,
      ratingAverage: c.ratingAverage ?? 0,
      ratingCount: c.ratingCount ?? 0,
      approxLngLat: approximate(c.location.geo),
    }))
    .filter((r) => r.availableUnits >= filters.units);

  const total = results.length;
  const page = Math.min(filters.page, Math.max(1, Math.ceil(total / pageSize)));
  return {
    items: results.slice((page - 1) * pageSize, page * pageSize),
    total,
    page,
    pageSize,
    truncated: candidates.length === CANDIDATE_LIMIT,
    window: { start: toDateOnly(start), end: toDateOnly(end) },
  };
}

export async function featuredListings(limit = 6) {
  const res = await searchListings(parseSearchFilters({}), limit);
  return res.items;
}

/** Areas and cities that currently have live listings, for search suggestions. */
export async function liveLocations() {
  await connectDB();
  const rows = await StorageListing.aggregate<{ _id: { area: string; city: string } }>([
    { $match: { status: "approved", totalUnits: { $gt: 0 } } },
    { $group: { _id: { area: "$searchArea", city: "$searchCity" } } },
    { $limit: 200 },
  ]);
  return rows.map((r) => r._id).filter((r) => r.area && r.city);
}
