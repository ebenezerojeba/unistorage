import { describe, expect, it } from "vitest";
import { applyBps, formatNaira, koboToNairaString, nairaToKobo, splitCommission } from "@/lib/money";

describe("money", () => {
  it("splits the documented 15% commission example exactly", () => {
    // Customer pays ₦10,000 -> provider ₦8,500, STORESPACE ₦1,500
    expect(splitCommission(1_000_000, 1500)).toEqual({ commissionKobo: 150_000, providerEarningKobo: 850_000 });
  });

  it("rounds half up with integer maths and never loses a kobo", () => {
    expect(applyBps(333, 1500)).toBe(50); // 49.95 -> 50
    const { commissionKobo, providerEarningKobo } = splitCommission(12_345, 1250);
    expect(commissionKobo + providerEarningKobo).toBe(12_345);
  });

  it("rejects non-integer amounts and rates", () => {
    expect(() => applyBps(10.5, 1500)).toThrow();
    expect(() => applyBps(100, 15.5)).toThrow();
  });

  it("parses naira strings without floating point", () => {
    expect(nairaToKobo("10,000")).toBe(1_000_000);
    expect(nairaToKobo("0.1")).toBe(10);
    expect(nairaToKobo("19.99")).toBe(1999);
    expect(() => nairaToKobo("1.234")).toThrow();
    expect(() => nairaToKobo("-5")).toThrow();
    expect(koboToNairaString(1999)).toBe("19.99");
  });

  it("formats naira", () => {
    expect(formatNaira(1_000_000)).toBe("₦10,000");
    expect(formatNaira(150)).toBe("₦1.50");
  });
});
