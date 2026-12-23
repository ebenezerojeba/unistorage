import { describe, expect, it } from "vitest";
import { addMonths, bookingEndDate, daysBetweenInclusive, lagosToday, parseDateOnly, toDateOnly } from "@/modules/booking/dates";
import { computePricing, recurringEligible } from "@/modules/booking/pricing";
import { peakUsage } from "@/modules/booking/availability";
import { formatPercentBps } from "@/lib/utils";

const d = (s: string) => parseDateOnly(s)!;

describe("booking dates", () => {
  it("parses strict calendar dates only", () => {
    expect(toDateOnly(d("2027-02-28"))).toBe("2027-02-28");
    expect(parseDateOnly("2027-02-29")).toBeNull();
    expect(parseDateOnly("2027-13-01")).toBeNull();
    expect(parseDateOnly("27-1-1")).toBeNull();
  });

  it("computes inclusive end dates for each unit", () => {
    expect(toDateOnly(bookingEndDate(d("2027-01-10"), "daily", 1))).toBe("2027-01-10");
    expect(toDateOnly(bookingEndDate(d("2027-01-10"), "daily", 3))).toBe("2027-01-12");
    expect(toDateOnly(bookingEndDate(d("2027-01-10"), "weekly", 2))).toBe("2027-01-23");
    expect(toDateOnly(bookingEndDate(d("2027-01-10"), "monthly", 1))).toBe("2027-02-09");
    expect(daysBetweenInclusive(d("2027-01-10"), d("2027-01-23"))).toBe(14);
  });

  it("clamps month arithmetic to shorter months", () => {
    expect(toDateOnly(addMonths(d("2027-01-31"), 1))).toBe("2027-02-28");
    expect(toDateOnly(addMonths(d("2028-01-31"), 1))).toBe("2028-02-29");
    expect(toDateOnly(addMonths(d("2027-11-30"), 3))).toBe("2028-02-29");
  });

  it("uses the Lagos calendar day, not UTC", () => {
    // 23:30 UTC on 31 Dec is already 00:30 on 1 Jan in Lagos (UTC+1).
    expect(toDateOnly(lagosToday(new Date("2026-12-31T23:30:00Z")))).toBe("2027-01-01");
    expect(toDateOnly(lagosToday(new Date("2026-12-31T22:30:00Z")))).toBe("2026-12-31");
  });
});

describe("booking pricing", () => {
  const base = {
    lines: [
      { planId: "a", name: "Suitcase", unitPriceKobo: 1_000_000, quantity: 2 },
      { planId: "b", name: "Carton", unitPriceKobo: 250_050, quantity: 1 },
    ],
    durationUnit: "monthly" as const,
    durationCount: 3,
    pickupFeeKobo: 300_000,
    returnDeliveryFeeKobo: 0,
    billingMode: "upfront" as const,
    commissionBps: 1500,
  };

  it("multiplies unit price by quantity and duration, in integer kobo", () => {
    const p = computePricing(base);
    expect(p.lines.map((l) => l.lineTotalKobo)).toEqual([6_000_000, 750_150]);
    expect(p.storageSubtotalKobo).toBe(6_750_150);
    expect(p.logisticsFeeKobo).toBe(300_000);
    expect(p.totalKobo).toBe(7_050_150);
    expect(p.firstChargeKobo).toBe(p.totalKobo);
    expect(p.cycleAmountKobo).toBeUndefined();
  });

  it("charges commission on storage only, matching the spec example", () => {
    const p = computePricing({ ...base, lines: [{ planId: "a", name: "x", unitPriceKobo: 1_000_000, quantity: 1 }], durationCount: 1 });
    expect(p.commissionKobo).toBe(150_000); // ₦1,500 of ₦10,000
    expect(p.providerEarningKobo).toBe(850_000); // ₦8,500
    expect(p.commissionKobo + p.providerEarningKobo).toBe(p.storageSubtotalKobo);
  });

  it("splits recurring bookings into a first charge and monthly cycles", () => {
    const p = computePricing({ ...base, billingMode: "monthly_recurring", returnDeliveryFeeKobo: 300_000 });
    expect(p.cycleAmountKobo).toBe(2_250_050);
    expect(p.firstChargeKobo).toBe(2_250_050 + 600_000);
    expect(p.firstChargeKobo + p.cycleAmountKobo! * 2).toBe(p.totalKobo);
  });

  it("only allows monthly payments on bookings of 2+ months", () => {
    expect(recurringEligible("monthly", 1)).toBe(false);
    expect(recurringEligible("weekly", 8)).toBe(false);
    expect(recurringEligible("monthly", 2)).toBe(true);
    expect(() => computePricing({ ...base, durationCount: 1, billingMode: "monthly_recurring" })).toThrow(/2 months/);
  });

  it("rejects non-integer quantities and unsafe totals", () => {
    expect(() => computePricing({ ...base, lines: [{ planId: "a", name: "x", unitPriceKobo: 100, quantity: 1.5 }] })).toThrow();
    expect(() => computePricing({ ...base, lines: [{ planId: "a", name: "x", unitPriceKobo: Number.MAX_SAFE_INTEGER, quantity: 2 }] })).toThrow();
  });
});

describe("capacity: peak usage", () => {
  const o = (start: string, end: string, quantity: number) => ({ start: d(start), end: d(end), quantity });

  it("doesn't double count bookings that don't overlap each other", () => {
    const occ = [o("2027-01-01", "2027-01-05", 2), o("2027-01-06", "2027-01-10", 2)];
    expect(peakUsage(occ, d("2027-01-01"), d("2027-01-10"))).toBe(2);
  });

  it("counts bookings that share a day, including the boundary day", () => {
    const occ = [o("2027-01-01", "2027-01-05", 2), o("2027-01-05", "2027-01-10", 1)];
    expect(peakUsage(occ, d("2027-01-01"), d("2027-01-10"))).toBe(3);
  });

  it("ignores usage outside the requested window", () => {
    const occ = [o("2027-01-01", "2027-01-05", 3), o("2027-01-20", "2027-01-25", 1)];
    expect(peakUsage(occ, d("2027-01-06"), d("2027-01-19"))).toBe(0);
    expect(peakUsage(occ, d("2027-01-05"), d("2027-01-20"))).toBe(3);
  });
});

describe("formatPercentBps", () => {
  it("formats basis points without float noise", () => {
    expect(formatPercentBps(1500)).toBe("15%");
    expect(formatPercentBps(1250)).toBe("12.5%");
    expect(formatPercentBps(1)).toBe("0.01%");
    expect(formatPercentBps(0)).toBe("0%");
  });
});
