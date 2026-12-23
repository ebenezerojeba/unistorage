import { describe, expect, it } from "vitest";
import { z } from "zod";
import { clip, collectAmounts, collectListingIds, nairaAmountsIn, redactUnverifiedAmounts, safeInternalLink, strictJsonSchema } from "@/modules/ai/guards";
import { rankCandidates, type MatchCriteria } from "@/modules/ai/ranking";
import type { SearchResult } from "@/modules/storage/search";

describe("naira amount detection", () => {
  it("finds amounts in the ways people write them, in kobo", () => {
    expect(nairaAmountsIn("₦10,000 a month")).toEqual([1_000_000]);
    expect(nairaAmountsIn("about N5000 or NGN 2,500.50")).toEqual([500_000, 250_050]);
    expect(nairaAmountsIn("₦5k each, ₦1.5m total")).toEqual([500_000, 150_000_000]);
    expect(nairaAmountsIn("costs 3,000 naira")).toEqual([300_000]);
    expect(nairaAmountsIn("3 suitcases for 2 months from 12 Jan")).toEqual([]);
  });

  it("keeps amounts our services returned and removes any other", () => {
    const allowed = collectAmounts({ totalKobo: 1_000_000, fromPrice: "from ₦3,000 a week" });
    const r = redactUnverifiedAmounts("It's ₦10,000 in total (₦3,000 a week). A discount brings it to ₦8,000.", allowed, "[x]");
    expect(r.text).toBe("It's ₦10,000 in total (₦3,000 a week). A discount brings it to [x].");
    expect(redactUnverifiedAmounts("Now ₦8,000 a week", allowed, "[x]").text).toBe("Now [x] a week");
    expect(r.redacted).toBe(1);
  });

  it("removes every amount when nothing was verified", () => {
    expect(redactUnverifiedAmounts("Only ₦500 a day!", new Set(), "").text).toBe("Only  a day!");
  });
});

describe("id, link and schema guards", () => {
  it("collects listing ids only from listingId fields", () => {
    const ids = collectListingIds({ listings: [{ listingId: "65A1b2c3d4e5f6a7b8c9d0e1", provider: "x" }], other: { id: "65a1b2c3d4e5f6a7b8c9d0e2" }, quote: { listingId: "not-an-id" } });
    expect([...ids]).toEqual(["65a1b2c3d4e5f6a7b8c9d0e1"]);
  });

  it("allows only relative links into the given section", () => {
    const pages = ["/provider/bookings", "/provider"];
    expect(safeInternalLink("/provider/bookings?status=active", pages)).toBe("/provider/bookings?status=active");
    expect(safeInternalLink("/provider", pages)).toBe("/provider");
    for (const bad of ["https://evil.example/provider", "//evil.example", "/admin/users", "/provider/../admin", "javascript:alert(1)", "/provider\\x"]) {
      expect(safeInternalLink(bad, pages)).toBeNull();
    }
  });

  it("produces a strict JSON schema: every field required, no extras, no unsupported limits", () => {
    const s = strictJsonSchema(z.strictObject({ a: z.string().max(5), b: z.array(z.strictObject({ c: z.number().int().min(1) })).max(3), d: z.string().nullable() }));
    expect(s).toMatchObject({ type: "object", required: ["a", "b", "d"], additionalProperties: false });
    const text = JSON.stringify(s);
    expect(text).not.toMatch(/maxLength|maxItems|minimum|\$schema/);
    expect(text).toContain('"additionalProperties":false');
  });

  it("clips long text on a word boundary", () => {
    expect(clip("one two three four", 10)).toBe("one two…");
    expect(clip("short", 10)).toBe("short");
  });
});

const listing = (over: Partial<SearchResult>): SearchResult => ({
  id: "a",
  slug: "a",
  title: "A",
  providerName: "P",
  providerType: "business",
  area: "Yaba",
  city: "Lagos",
  state: "Lagos",
  pricingModel: "item",
  categories: ["bags_suitcases"],
  pickupAvailable: false,
  minMonthlyKobo: 1_000_000,
  totalUnits: 10,
  availableUnits: 5,
  ratingAverage: 0,
  ratingCount: 0,
  ...over,
});
const criteria = (over: Partial<MatchCriteria> = {}): MatchCriteria => ({ location: null, units: 2, durationUnit: "monthly", maxPriceKobo: null, needsPickup: false, category: null, ...over });

describe("deterministic ranking", () => {
  it("prefers the requested place, budget and pickup, and explains why", () => {
    const items = [
      listing({ id: "far", area: "Ikeja", minMonthlyKobo: 800_000 }),
      listing({ id: "near", area: "Akoka", nearbyUniversity: "UNILAG", pickupAvailable: true, minMonthlyKobo: 1_200_000 }),
      listing({ id: "pricey", area: "Akoka", minMonthlyKobo: 5_000_000 }),
    ];
    const ranked = rankCandidates(items, criteria({ location: "unilag", maxPriceKobo: 1_500_000, needsPickup: true }));
    expect(ranked.map((r) => r.item.id)).toEqual(["near", "far", "pricey"]);
    expect(ranked[0]!.reasons).toEqual(expect.arrayContaining(["Near UNILAG", "Within your budget: from ₦12,000 a month", "Offers pickup from your address"]));
  });

  it("is stable: same input, same order", () => {
    const items = [listing({ id: "b" }), listing({ id: "a" }), listing({ id: "c" })];
    const once = rankCandidates(items, criteria()).map((r) => r.item.id);
    expect(rankCandidates([...items].reverse(), criteria()).map((r) => r.item.id)).toEqual(once);
  });

  it("pushes listings that can't be booked by the requested unit down", () => {
    const ranked = rankCandidates([listing({ id: "no-daily", minDailyKobo: undefined }), listing({ id: "daily", minDailyKobo: 50_000 })], criteria({ durationUnit: "daily" }));
    expect(ranked[0]!.item.id).toBe("daily");
  });
});
