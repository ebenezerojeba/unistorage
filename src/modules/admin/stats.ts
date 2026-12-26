import "server-only";
import { connectDB } from "@/lib/db";
import { applyBps } from "@/lib/money";
import { Booking } from "@/modules/booking/model";
import { Dispute } from "@/modules/dispute/model";
import { LogisticsRequest } from "@/modules/logistics/model";
import { Payment } from "@/modules/payment/model";
import { ProviderProfile } from "@/modules/provider/model";
import { Settlement } from "@/modules/settlement/model";
import { StorageListing } from "@/modules/storage/model";
import { User } from "@/modules/user/model";

const PROCESSED = { processedAt: { $ne: null }, status: { $in: ["success", "partially_refunded", "refunded"] } };

/**
 * Platform figures for the admin overview, all from the database. Revenue
 * and commission are net of refunds: a storage refund gives back the
 * commission on it, a transport refund doesn't touch commission.
 */
export async function platformStats() {
  await connectDB();
  const [users, customers, verifiedProviders, pendingProviders, liveListings, pendingListings, bookings, money, refunded, disputes, settlements, reviewPayments, deletionRequests, logistics, recentPayments] = await Promise.all([
    User.countDocuments({ status: { $ne: "deleted" } }),
    User.countDocuments({ role: "customer", status: { $ne: "deleted" } }),
    ProviderProfile.countDocuments({ status: "approved" }),
    ProviderProfile.countDocuments({ status: "pending" }),
    StorageListing.countDocuments({ status: "approved" }),
    StorageListing.countDocuments({ status: "pending_review" }),
    Booking.aggregate<{ _id: string; n: number }>([{ $match: { status: { $in: ["confirmed", "active", "completed", "cancelled"] }, confirmedAt: { $ne: null } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    Payment.aggregate<{ _id: null; amount: number; storage: number; logistics: number; commission: number; refunded: number; count: number }>([
      { $match: PROCESSED },
      { $group: { _id: null, amount: { $sum: "$amountKobo" }, storage: { $sum: "$storageAmountKobo" }, logistics: { $sum: "$logisticsAmountKobo" }, commission: { $sum: "$commissionKobo" }, refunded: { $sum: "$refundedKobo" }, count: { $sum: 1 } } },
    ]),
    Payment.find({ ...PROCESSED, refundedKobo: { $gt: 0 } }).select("commissionBps storageAmountKobo refunds").lean(),
    Dispute.countDocuments({ status: { $in: ["open", "investigating"] } }),
    Settlement.aggregate<{ _id: string; n: number; payout: number }>([{ $group: { _id: "$status", n: { $sum: 1 }, payout: { $sum: "$payoutKobo" } } }]),
    Payment.countDocuments({ requiresManualReview: true }),
    User.countDocuments({ deletionRequestedAt: { $ne: null }, status: { $ne: "deleted" } }),
    LogisticsRequest.aggregate<{ _id: string; n: number }>([{ $match: { status: { $in: ["requested", "assigned", "in_transit", "delivered"] } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    Payment.find({ processedAt: { $ne: null } }).select("reference purpose amountKobo status paidAt customer booking").populate("customer", "name").populate("booking", "reference").sort({ paidAt: -1 }).limit(8).lean(),
  ]);

  const m = money[0] ?? { amount: 0, storage: 0, logistics: 0, commission: 0, refunded: 0, count: 0 };
  let storageRefunded = 0;
  let commissionReturned = 0;
  type R = { status: string; amountKobo: number; portion?: string };
  for (const p of refunded) {
    const sr = Math.min(
      p.storageAmountKobo,
      (p.refunds as R[]).filter((r) => r.status === "processed" && (r.portion ?? "storage") === "storage").reduce((s, r) => s + r.amountKobo, 0),
    );
    storageRefunded += sr;
    commissionReturned += applyBps(sr, p.commissionBps);
  }
  const by = <T extends { _id: string }>(rows: T[]) => Object.fromEntries(rows.map((r) => [r._id, r])) as Record<string, T | undefined>;
  const b = by(bookings);
  const st = by(settlements);
  const lg = by(logistics);
  return {
    users,
    customers,
    verifiedProviders,
    pendingProviders,
    liveListings,
    pendingListings,
    bookings: {
      total: bookings.reduce((s, r) => s + r.n, 0),
      active: (b.confirmed?.n ?? 0) + (b.active?.n ?? 0),
      completed: b.completed?.n ?? 0,
      cancelled: b.cancelled?.n ?? 0,
    },
    revenue: {
      grossKobo: m.amount,
      netKobo: m.amount - m.refunded,
      storageNetKobo: m.storage - storageRefunded,
      transportNetKobo: m.logistics - (m.refunded - storageRefunded),
      refundedKobo: m.refunded,
      payments: m.count,
    },
    commissionKobo: m.commission - commissionReturned,
    openDisputes: disputes,
    settlements: { pending: st.pending?.n ?? 0, approved: st.approved?.n ?? 0, paidKobo: st.paid?.payout ?? 0, approvedKobo: st.approved?.payout ?? 0 },
    reviewPayments,
    deletionRequests,
    logistics: { requested: lg.requested?.n ?? 0, assigned: lg.assigned?.n ?? 0, inTransit: lg.in_transit?.n ?? 0, delivered: lg.delivered?.n ?? 0 },
    recentPayments,
  };
}

export type TrendPoint = { day: string; value: number };

/**
 * Daily totals for the last `days` Lagos calendar days, oldest first, with
 * empty days filled in: money received (processed payments, before refunds)
 * and bookings confirmed.
 */
export async function platformTrends(days = 30): Promise<{ received: TrendPoint[]; bookings: TrendPoint[] }> {
  await connectDB();
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" });
  const now = Date.now();
  const keys = Array.from({ length: days }, (_, i) => fmt.format(new Date(now - (days - 1 - i) * 86_400_000)));
  const since = new Date(`${keys[0]}T00:00:00+01:00`); // Lagos is UTC+1 all year
  const byDay = (field: string) => ({ $dateToString: { format: "%Y-%m-%d", date: field, timezone: "Africa/Lagos" } });
  const [received, bookings] = await Promise.all([
    Payment.aggregate<{ _id: string; v: number }>([{ $match: { ...PROCESSED, paidAt: { $gte: since } } }, { $group: { _id: byDay("$paidAt"), v: { $sum: "$amountKobo" } } }]),
    Booking.aggregate<{ _id: string; v: number }>([{ $match: { confirmedAt: { $gte: since } } }, { $group: { _id: byDay("$confirmedAt"), v: { $sum: 1 } } }]),
  ]);
  const fill = (rows: { _id: string; v: number }[]) => {
    const m = new Map(rows.map((r) => [r._id, r.v]));
    return keys.map((day) => ({ day, value: m.get(day) ?? 0 }));
  };
  return { received: fill(received), bookings: fill(bookings) };
}
