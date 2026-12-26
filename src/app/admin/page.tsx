import type { Metadata } from "next";
import Link from "next/link";
import { Banknote, CalendarCheck, Percent, ShieldCheck, Truck, UserCheck, Users, Warehouse } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { StatCard } from "@/components/shared/stat-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { PAYMENT_PURPOSE_LABELS } from "@/components/booking/booking-labels";
import { formatNaira } from "@/lib/money";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { AuditLog } from "@/modules/admin/model";
import { platformStats, platformTrends } from "@/modules/admin/stats";
import { TrendBars } from "@/components/admin/trend-bars";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminHome() {
  await requirePageUser(["admin"]);
  const [s, recent, trends] = await Promise.all([platformStats(), AuditLog.find().sort({ createdAt: -1 }).limit(8).lean(), platformTrends(30)]);
  const receivedTotal = trends.received.reduce((t, p) => t + p.value, 0);
  const bookingsTotal = trends.bookings.reduce((t, p) => t + p.value, 0);
  const queue = [
    { href: "/admin/providers?status=pending", label: "Provider applications", n: s.pendingProviders },
    { href: "/admin/listings?status=pending_review", label: "Listings to review", n: s.pendingListings },
    { href: "/admin/disputes", label: "Open disputes", n: s.openDisputes },
    { href: "/admin/settlements?status=pending", label: "Settlements to approve", n: s.settlements.pending },
    { href: "/admin/settlements?status=approved", label: "Settlements to pay", n: s.settlements.approved },
    { href: "/admin/payments?review=1", label: "Payments to review", n: s.reviewPayments },
    { href: "/admin/logistics?status=requested", label: "Transport to assign", n: s.logistics.requested },
    { href: "/admin/users?deletion=1", label: "Account deletion requests", n: s.deletionRequests },
  ];
  return (
    <>
      <PageHeader title="Platform overview" description="Live figures. Revenue and commission are after refunds." />
      <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Total users" value={s.users} icon={Users} hint={`${s.customers} customers`} />
        <StatCard label="Verified providers" value={s.verifiedProviders} icon={UserCheck} hint={`${s.pendingProviders} waiting for review`} />
        <StatCard label="Active listings" value={s.liveListings} icon={Warehouse} hint={`${s.pendingListings} waiting for review`} />
        <StatCard label="Total bookings" value={s.bookings.total} icon={CalendarCheck} hint={`${s.bookings.active} current · ${s.bookings.completed} completed · ${s.bookings.cancelled} cancelled`} />
        <StatCard label="Booking revenue" value={formatNaira(s.revenue.netKobo)} icon={Banknote} hint={`${formatNaira(s.revenue.storageNetKobo)} storage · ${formatNaira(s.revenue.transportNetKobo)} transport`} />
        <StatCard label="Platform commission" value={formatNaira(s.commissionKobo)} icon={Percent} hint="On storage only" />
        <StatCard label="Refunded" value={formatNaira(s.revenue.refundedKobo)} hint={`${s.revenue.payments} payments received`} />
        <StatCard label="Paid out to providers" value={formatNaira(s.settlements.paidKobo)} icon={ShieldCheck} hint={s.settlements.approvedKobo ? `${formatNaira(s.settlements.approvedKobo)} approved, not sent` : undefined} />
      </div>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Last 30 days</CardTitle>
          <p className="text-sm text-muted-foreground">Daily, Lagos time. Money received is before refunds.</p>
        </CardHeader>
        <CardContent className="grid gap-x-10 gap-y-8 pt-4 md:grid-cols-2">
          <TrendBars title="Money received" total={formatNaira(receivedTotal)} points={trends.received} format={(v) => formatNaira(v)} empty="No payments in the last 30 days" />
          <TrendBars title="Bookings confirmed" total={String(bookingsTotal)} points={trends.bookings} format={(v) => String(v)} empty="No bookings in the last 30 days" />
        </CardContent>
      </Card>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Needs attention</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {queue.map((q) => (
              <Link key={q.href} className="flex justify-between rounded-xl border p-3 transition-colors hover:bg-sand/60" href={q.href}>
                <span>{q.label}</span>
                <span className={q.n ? "font-semibold" : "text-muted-foreground"}>{q.n}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Truck className="size-4" aria-hidden /> Logistics
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(
              [
                ["requested", "Waiting for a partner", s.logistics.requested],
                ["assigned", "Partner assigned", s.logistics.assigned],
                ["in_transit", "On the road", s.logistics.inTransit],
                ["delivered", "Delivered, awaiting confirmation", s.logistics.delivered],
              ] as const
            ).map(([status, label, n]) => (
              <Link key={status} href={`/admin/logistics?status=${status}`} className="flex justify-between rounded-xl border p-3 transition-colors hover:bg-sand/60">
                <span>{label}</span>
                <span className={n ? "font-semibold" : "text-muted-foreground"}>{n}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Recent transactions</CardTitle>
          </CardHeader>
          <CardContent>
            {s.recentPayments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No payments yet.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {s.recentPayments.map((p) => (
                  <li key={p._id.toString()} className="flex items-start justify-between gap-3">
                    <span>
                      {(p.customer as unknown as { name: string } | null)?.name}
                      <span className="block text-xs text-muted-foreground">
                        {PAYMENT_PURPOSE_LABELS[p.purpose]} · {(p.booking as unknown as { reference: string } | null)?.reference} · {formatDate(p.paidAt, true)}
                      </span>
                    </span>
                    <span className="text-right tabular-nums">
                      {formatNaira(p.amountKobo)}
                      <span className="block">
                        <StatusBadge status={p.status} />
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/admin/payments" className="mt-3 block text-sm text-primary hover:underline">
              All payments
            </Link>
          </CardContent>
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Recent activity</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm">
            {recent.map((a) => (
              <li key={a._id.toString()} className="flex justify-between gap-3">
                <span>
                  <span className="font-mono text-xs">{a.action}</span> {a.summary && <span className="text-muted-foreground">· {a.summary}</span>}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{formatDate(a.createdAt, true)}</span>
              </li>
            ))}
          </ul>
          <Link href="/admin/audit-logs" className="mt-3 block text-sm text-primary hover:underline">
            Full audit log
          </Link>
        </CardContent>
      </Card>
    </>
  );
}
