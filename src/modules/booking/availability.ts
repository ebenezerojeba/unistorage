import "server-only";
import { Types, type ClientSession } from "mongoose";
import { BookingItem } from "./model";
import { addDays } from "./dates";

export type Occupancy = { start: Date; end: Date; quantity: number };

/**
 * Peak number of units in use on any single day of [start, end] (inclusive
 * calendar days). Uses a sweep so two bookings that don't overlap each other
 * aren't double counted.
 */
export function peakUsage(occupancies: Occupancy[], start: Date, end: Date): number {
  const events: [number, number][] = [];
  for (const o of occupancies) {
    const s = Math.max(o.start.getTime(), start.getTime());
    const e = Math.min(o.end.getTime(), end.getTime());
    if (s > e) continue;
    events.push([s, o.quantity], [addDays(new Date(e), 1).getTime(), -o.quantity]);
  }
  // Releases at a timestamp happen before new occupancy at the same timestamp.
  events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let current = 0;
  let peak = 0;
  for (const [, delta] of events) {
    current += delta;
    if (current > peak) peak = current;
  }
  return peak;
}

/** Reservations that currently consume capacity: confirmed ones, and unexpired payment holds. */
export function activeReservationFilter(now = new Date()) {
  return { $or: [{ reservationState: "reserved" }, { reservationState: "held", holdExpiresAt: { $gt: now } }] };
}

/**
 * Peak units in use per pricing plan over [start, end]. Phase 4 calls this
 * inside the reservation transaction; on its own it is advisory.
 */
export async function usageByPlan(
  planIds: (Types.ObjectId | string)[],
  start: Date,
  end: Date,
  session?: ClientSession,
  excludeBooking?: Types.ObjectId | string,
): Promise<Map<string, number>> {
  const usage = new Map<string, number>(planIds.map((id) => [id.toString(), 0]));
  if (planIds.length === 0) return usage;
  const items = await BookingItem.find({
    pricingPlan: { $in: planIds.map((id) => new Types.ObjectId(id.toString())) },
    startDate: { $lte: end },
    endDate: { $gte: start },
    ...activeReservationFilter(),
    ...(excludeBooking ? { booking: { $ne: new Types.ObjectId(excludeBooking.toString()) } } : {}),
  })
    .select("pricingPlan startDate endDate quantity")
    .session(session ?? null)
    .lean();
  const grouped = new Map<string, Occupancy[]>();
  for (const it of items) {
    const key = it.pricingPlan.toString();
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push({ start: it.startDate, end: it.endDate, quantity: it.quantity });
  }
  for (const [key, occ] of grouped) usage.set(key, peakUsage(occ, start, end));
  return usage;
}

/** Units still bookable per plan for the window (optionally ignoring one booking's own reservation). */
export async function availabilityByPlan(
  plans: { _id: Types.ObjectId; totalUnits: number }[],
  start: Date,
  end: Date,
  session?: ClientSession,
  excludeBooking?: Types.ObjectId | string,
) {
  const usage = await usageByPlan(plans.map((p) => p._id), start, end, session, excludeBooking);
  return new Map(plans.map((p) => [p._id.toString(), Math.max(0, p.totalUnits - (usage.get(p._id.toString()) ?? 0))]));
}
