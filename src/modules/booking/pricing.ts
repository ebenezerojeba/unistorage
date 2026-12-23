import { assertKobo, splitCommission, type Kobo } from "@/lib/money";
import type { DurationUnit } from "@/modules/storage/constants";
import type { BillingMode } from "./constants";

/**
 * Pure booking price calculation. This is the only place prices are
 * computed; the browser only ever displays what the server returns.
 * Commission applies to storage only; transport charges are separate.
 */

export type PriceLineInput = { planId: string; name: string; unitPriceKobo: Kobo; quantity: number };
export type PricingInput = {
  lines: PriceLineInput[];
  durationUnit: DurationUnit;
  durationCount: number;
  pickupFeeKobo: Kobo;
  returnDeliveryFeeKobo: Kobo;
  billingMode: BillingMode;
  commissionBps: number;
};

export function recurringEligible(unit: DurationUnit, count: number) {
  return unit === "monthly" && count >= 2;
}

function safeMul(...factors: number[]): Kobo {
  const v = factors.reduce((a, b) => a * b, 1);
  assertKobo(v, "price");
  return v;
}

export function computePricing(input: PricingInput) {
  if (!Number.isInteger(input.durationCount) || input.durationCount < 1) throw new Error("durationCount must be a positive integer");
  if (input.billingMode === "monthly_recurring" && !recurringEligible(input.durationUnit, input.durationCount)) {
    throw new Error("Monthly payments are only available for bookings of 2 months or more");
  }
  const lines = input.lines.map((l) => {
    if (!Number.isInteger(l.quantity) || l.quantity < 1) throw new Error("quantity must be a positive integer");
    assertKobo(l.unitPriceKobo, "unit price");
    const cycleKobo = safeMul(l.unitPriceKobo, l.quantity);
    return { ...l, cycleKobo, lineTotalKobo: safeMul(cycleKobo, input.durationCount) };
  });
  const cycleAmountKobo = lines.reduce((s, l) => s + l.cycleKobo, 0);
  const storageSubtotalKobo = lines.reduce((s, l) => s + l.lineTotalKobo, 0);
  const logisticsFeeKobo = input.pickupFeeKobo + input.returnDeliveryFeeKobo;
  const totalKobo = storageSubtotalKobo + logisticsFeeKobo;
  [cycleAmountKobo, storageSubtotalKobo, logisticsFeeKobo, totalKobo].forEach((v) => assertKobo(v));
  const recurring = input.billingMode === "monthly_recurring";
  // Recurring: the first charge covers month one plus all transport; later months charge storage only.
  const firstChargeKobo = recurring ? cycleAmountKobo + logisticsFeeKobo : totalKobo;
  const { commissionKobo, providerEarningKobo } = splitCommission(storageSubtotalKobo, input.commissionBps);
  return {
    lines,
    storageSubtotalKobo,
    pickupFeeKobo: input.pickupFeeKobo,
    returnDeliveryFeeKobo: input.returnDeliveryFeeKobo,
    logisticsFeeKobo,
    totalKobo,
    firstChargeKobo,
    cycleAmountKobo: recurring ? cycleAmountKobo : undefined,
    commissionBps: input.commissionBps,
    commissionKobo,
    providerEarningKobo,
  };
}

export type ComputedPricing = ReturnType<typeof computePricing>;
