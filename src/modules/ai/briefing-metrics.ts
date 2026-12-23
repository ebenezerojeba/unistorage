import "server-only";
import { formatNaira } from "@/lib/money";
import { platformStats } from "@/modules/admin/stats";

/**
 * Platform totals for the AI briefing: counts and sums only. Customer names
 * and recent payment details from the overview are deliberately left out.
 */
export async function briefingMetrics() {
  const s = await platformStats();
  return {
    users: s.users,
    customers: s.customers,
    verifiedProviders: s.verifiedProviders,
    providersAwaitingVerification: s.pendingProviders,
    liveListings: s.liveListings,
    listingsAwaitingReview: s.pendingListings,
    bookings: s.bookings,
    revenue: {
      gross: formatNaira(s.revenue.grossKobo),
      netOfRefunds: formatNaira(s.revenue.netKobo),
      refunded: formatNaira(s.revenue.refundedKobo),
      payments: s.revenue.payments,
    },
    commissionEarned: formatNaira(s.commissionKobo),
  };
}
