import { DURATION_LABELS, type DurationUnit } from "@/modules/storage/constants";

export function durationText(unit: DurationUnit, count: number) {
  const l = DURATION_LABELS[unit];
  return `${count} ${count === 1 ? l.unit : l.plural}`;
}

export const PAYMENT_PURPOSE_LABELS: Record<string, string> = {
  booking: "Booking",
  subscription_renewal: "Monthly payment",
  logistics: "Logistics",
};

export const UNIT_NOUNS: Record<DurationUnit, [string, string]> = { daily: ["day", "days"], weekly: ["week", "weeks"], monthly: ["month", "months"] };
