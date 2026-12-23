import type { DurationUnit } from "@/modules/storage/constants";

/**
 * Booking dates are calendar days in Africa/Lagos, stored as UTC midnight of
 * that calendar date. A booking covers startDate..endDate inclusive.
 */

const DAY_MS = 86_400_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse "YYYY-MM-DD" strictly into a UTC-midnight Date, or null if invalid. */
export function parseDateOnly(value: string): Date | null {
  const m = DATE_RE.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date;
}

export function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Today's calendar date in Lagos, as UTC midnight. */
export function lagosToday(now = new Date()): Date {
  const s = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return parseDateOnly(s)!;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** Add calendar months, clamping to the end of shorter months (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(date: Date, months: number): Date {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(date.getUTCDate(), lastDay)));
}

/** Inclusive last day of a booking that starts on `start` and lasts `count` units. */
export function bookingEndDate(start: Date, unit: DurationUnit, count: number): Date {
  const exclusiveEnd = unit === "daily" ? addDays(start, count) : unit === "weekly" ? addDays(start, count * 7) : addMonths(start, count);
  return addDays(exclusiveEnd, -1);
}

export function daysBetweenInclusive(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;
}

export const MAX_ADVANCE_DAYS = 180;
export const MAX_DURATION: Record<DurationUnit, number> = { daily: 90, weekly: 52, monthly: 24 };
