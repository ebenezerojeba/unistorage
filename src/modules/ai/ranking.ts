/**
 * Fixed, explainable ranking for storage matches. Pure function: the same
 * candidates and criteria always give the same order and the same reasons.
 * Candidates must already be eligible (approved, enough free capacity).
 */
import { formatNaira } from "@/lib/money";
import type { DurationUnit } from "@/modules/storage/constants";
import type { SearchResult } from "@/modules/storage/search";

export type MatchCriteria = {
  location: string | null;
  units: number;
  durationUnit: DurationUnit;
  /** Per unit per duration unit. */
  maxPriceKobo: number | null;
  needsPickup: boolean;
  category: string | null;
};

const PRICE: Record<DurationUnit, "minDailyKobo" | "minWeeklyKobo" | "minMonthlyKobo"> = { daily: "minDailyKobo", weekly: "minWeeklyKobo", monthly: "minMonthlyKobo" };
const PER: Record<DurationUnit, string> = { daily: "a day", weekly: "a week", monthly: "a month" };

export function rankCandidates(items: SearchResult[], c: MatchCriteria) {
  const prices = items.map((i) => i[PRICE[c.durationUnit]]).filter((p): p is number => p != null);
  const cheapest = prices.length ? Math.min(...prices) : undefined;
  const loc = c.location?.trim().toLowerCase();

  return items
    .map((item) => {
      let score = 0;
      const reasons: string[] = [];
      const price = item[PRICE[c.durationUnit]];

      if (loc) {
        const fields = [item.area, item.city, item.nearbyUniversity ?? ""].map((f) => f.toLowerCase());
        if (fields.some((f) => f === loc || f.includes(loc))) {
          score += 30;
          reasons.push(item.nearbyUniversity?.toLowerCase().includes(loc) ? `Near ${item.nearbyUniversity}` : `In ${item.area}, ${item.city}`);
        }
      }
      if (price != null) {
        if (c.maxPriceKobo != null && price <= c.maxPriceKobo) {
          score += 20;
          reasons.push(`Within your budget: from ${formatNaira(price)} ${PER[c.durationUnit]}`);
        }
        if (cheapest != null && price === cheapest && items.length > 1) {
          score += 10;
          reasons.push("Lowest starting price of these matches");
        }
      } else {
        score -= 15; // can't be booked by the requested unit
      }
      if (c.needsPickup && item.pickupAvailable) {
        score += 15;
        reasons.push("Offers pickup from your address");
      }
      if (c.category && item.categories.includes(c.category)) score += 10;

      // Ratings count once there are a few; an unrated listing isn't penalised.
      if (item.ratingCount >= 3) {
        score += Math.round(item.ratingAverage * 4);
        if (item.ratingAverage >= 4.5) reasons.push(`Rated ${item.ratingAverage.toFixed(1)} by ${item.ratingCount} customers`);
      }
      const headroom = item.availableUnits - c.units;
      score += Math.min(headroom, 10);
      reasons.push(item.availableUnits === c.units ? `Exactly ${c.units} unit${c.units === 1 ? "" : "s"} left for your dates` : `${item.availableUnits} units free for your dates`);

      return { item, score, reasons: reasons.slice(0, 4) };
    })
    .sort((a, b) => b.score - a.score || (a.item[PRICE[c.durationUnit]] ?? Infinity) - (b.item[PRICE[c.durationUnit]] ?? Infinity) || a.item.id.localeCompare(b.item.id));
}
