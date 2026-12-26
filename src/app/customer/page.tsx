import type { Metadata } from "next";
import { Types } from "mongoose";
import Link from "next/link";
import { ArrowRight, Bell, CalendarClock, CalendarCheck, Package, Search } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { StatCard } from "@/components/shared/stat-card";
import { requirePageUser } from "@/modules/auth/session";
import { listNotifications } from "@/modules/notification/service";
import { formatDate } from "@/lib/utils";
import { formatNaira } from "@/lib/money";
import { StatusBadge } from "@/components/ui/badge";
import { listCustomerBookings } from "@/modules/booking/service";
import { Booking } from "@/modules/booking/model";
import { InventoryRecord } from "@/modules/inventory/model";
import { Subscription } from "@/modules/subscription/model";

export const metadata: Metadata = { title: "My storage" };

const DAY = 86_400_000;

export default async function CustomerHome() {
  const user = await requirePageUser(["customer"]);
  const now = new Date();
  const [notes, recent, pastDue, activeCount, upcomingCount, stored, nextEnding] = await Promise.all([
    listNotifications(user.id, 5),
    listCustomerBookings(user.id, {}, 1, 5),
    Subscription.countDocuments({ customer: user.id, status: "past_due" }),
    Booking.countDocuments({ customer: user.id, status: "active" }),
    Booking.countDocuments({ customer: user.id, status: "confirmed" }),
    InventoryRecord.aggregate<{ n: number }>([
      { $match: { customer: new Types.ObjectId(user.id), status: { $in: ["received", "in_storage", "collection_requested"] } } },
      { $group: { _id: null, n: { $sum: "$quantity" } } },
    ]),
    Booking.findOne({ customer: user.id, status: "active", endDate: { $gte: now } }).sort({ endDate: 1 }).select("endDate").lean(),
  ]);
  const itemsStored = stored[0]?.n ?? 0;
  const daysLeft = nextEnding ? Math.max(0, Math.ceil((new Date(nextEnding.endDate).getTime() - now.getTime()) / DAY)) : null;

  return (
    <>
      <PageHeader
        title={`Welcome back, ${user.name.split(" ")[0]}`}
        description="Your bookings and stored belongings at a glance."
        actions={
          <Button asChild>
            <Link href="/search">
              <Search aria-hidden /> Find storage
            </Link>
          </Button>
        }
      />
      {pastDue > 0 && (
        <Alert tone="warning" className="mb-6">
          A monthly payment is overdue.{" "}
          <Link href="/customer/subscriptions" className="font-medium underline">
            Pay now
          </Link>
        </Alert>
      )}

      <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Active bookings" value={activeCount} icon={CalendarCheck} hint="Storage in use right now" />
        <StatCard label="Upcoming" value={upcomingCount} icon={CalendarClock} hint="Confirmed, not started yet" />
        <StatCard label="Items in storage" value={itemsStored} icon={Package} hint="Checked in by providers" />
        <StatCard label="Next booking ends" value={daysLeft == null ? "—" : daysLeft === 0 ? "Today" : `${daysLeft} ${daysLeft === 1 ? "day" : "days"}`} icon={Bell} hint={nextEnding ? formatDate(nextEnding.endDate) : "No active bookings"} />
      </div>

      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        {recent.items.length === 0 ? (
          <EmptyState
            icon={Search}
            title="No bookings yet"
            description="Find a verified storage provider near you and book for days, weeks or months."
            action={
              <Button asChild>
                <Link href="/search">Find storage</Link>
              </Button>
            }
          />
        ) : (
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle as="h2">Recent bookings</CardTitle>
              <Link href="/customer/bookings" className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-sm font-semibold text-primary hover:underline">
                See all <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </CardHeader>
            <CardContent>
              <ul className="stagger space-y-2.5">
                {recent.items.map((b) => {
                  const start = new Date(b.startDate).getTime();
                  const end = new Date(b.endDate).getTime();
                  const progress = b.status === "active" && end > start ? Math.min(1, Math.max(0, (now.getTime() - start) / (end - start))) : b.status === "completed" ? 1 : 0;
                  return (
                    <li key={b._id.toString()}>
                      <Link
                        href={`/customer/bookings/${b._id}`}
                        className="block rounded-2xl border border-border/80 p-4 transition-[border-color,background-color] hover:border-primary/30 hover:bg-secondary/30"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold">{(b.listing as unknown as { title: string } | null)?.title ?? b.reference}</span>
                            <span className="tnum mt-0.5 block text-xs text-muted-foreground">
                              {formatDate(b.startDate)} – {formatDate(b.endDate)} · {formatNaira(b.pricing.totalKobo)}
                            </span>
                          </span>
                          <StatusBadge status={b.status} />
                        </div>
                        {b.status === "active" && (
                          <div className="mt-3" aria-label={`${Math.round(progress * 100)}% of the booking period used`}>
                            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                              <div className="h-full rounded-full bg-emerald" style={{ width: `${Math.max(4, progress * 100)}%` }} />
                            </div>
                          </div>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle as="h2">Notifications</CardTitle>
            <Link href="/customer/notifications" className="text-sm font-semibold text-primary hover:underline">
              All
            </Link>
          </CardHeader>
          <CardContent>
            {notes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No notifications yet.</p>
            ) : (
              <ul className="space-y-4 text-sm">
                {notes.map((n) => (
                  <li key={n._id.toString()} className="relative pl-4">
                    <span aria-hidden className="absolute left-0 top-1.5 size-1.5 rounded-full bg-emerald" />
                    <p className="font-semibold">{n.title}</p>
                    <p className="mt-0.5 leading-relaxed text-muted-foreground">{n.body}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{formatDate(n.createdAt, true)}</p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
