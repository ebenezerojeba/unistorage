import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Boxes, CalendarDays, ClipboardCheck, ShieldCheck, Wallet, Warehouse } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { StatCard } from "@/components/shared/stat-card";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { durationText } from "@/components/booking/booking-labels";
import { requirePageUser } from "@/modules/auth/session";
import { getProviderProfileForUser } from "@/modules/provider/service";
import { PricingPlan, StorageListing, StorageLocation } from "@/modules/storage/model";
import { Booking, BookingItem } from "@/modules/booking/model";
import { activeReservationFilter } from "@/modules/booking/availability";
import { addDays, lagosToday } from "@/modules/booking/dates";
import { CollectionRequest } from "@/modules/collection/model";
import { listNotifications } from "@/modules/notification/service";
import { providerEarningsSummary } from "@/modules/settlement/service";
import { formatNaira } from "@/lib/money";
import { cn, formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Provider dashboard" };

const WINDOW_DAYS = 14;
const DAY_FMT = new Intl.DateTimeFormat("en-NG", { weekday: "short", day: "numeric", timeZone: "UTC" });

export default async function ProviderHome() {
  const user = await requirePageUser(["provider"]);
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");

  const today = lagosToday();
  const windowEnd = addDays(today, WINDOW_DAYS - 1);
  const approved = await StorageListing.find({ provider: profile._id, status: "approved" }).select("title").lean();
  const plans = approved.length
    ? await PricingPlan.find({ listing: { $in: approved.map((l) => l._id) }, isActive: true }).select("listing totalUnits").lean()
    : [];

  const [pending, drafts, locations, notes, toApprove, items, arrivals, earnings] = await Promise.all([
    StorageListing.countDocuments({ provider: profile._id, status: "pending_review" }),
    StorageListing.countDocuments({ provider: profile._id, status: { $in: ["draft", "rejected"] } }),
    StorageLocation.countDocuments({ provider: profile._id, isActive: true }),
    listNotifications(user.id, 5),
    CollectionRequest.countDocuments({ provider: profile._id, status: "requested" }),
    plans.length
      ? BookingItem.find({ pricingPlan: { $in: plans.map((p) => p._id) }, startDate: { $lte: windowEnd }, endDate: { $gte: today }, ...activeReservationFilter() })
          .select("listing startDate endDate quantity")
          .lean()
      : Promise.resolve([]),
    Booking.find({ provider: profile._id, status: "confirmed", startDate: { $gte: today, $lte: windowEnd } })
      .select("reference startDate durationUnit durationCount fulfilment listing")
      .populate("listing", "title")
      .sort({ startDate: 1 })
      .limit(5)
      .lean(),
    providerEarningsSummary(profile._id.toString()),
  ]);

  // Units in use per day over the next two weeks, from real reservations (confirmed, or unexpired payment holds).
  const capacity = plans.reduce((t, p) => t + p.totalUnits, 0);
  const days = Array.from({ length: WINDOW_DAYS }, (_, i) => {
    const day = addDays(today, i).getTime();
    const used = items.reduce((t, it) => (it.startDate.getTime() <= day && it.endDate.getTime() >= day ? t + it.quantity : t), 0);
    return { day: new Date(day), used };
  });
  const usedToday = days[0]?.used ?? 0;
  const busiest = days.reduce((m, d) => Math.max(m, d.used), 0);

  const perListing = approved.map((l) => {
    const id = l._id.toString();
    const total = plans.filter((p) => p.listing.toString() === id).reduce((t, p) => t + p.totalUnits, 0);
    const used = items.filter((it) => it.listing.toString() === id && it.startDate.getTime() <= today.getTime() && it.endDate.getTime() >= today.getTime()).reduce((t, it) => t + it.quantity, 0);
    return { id, title: l.title, total, used: Math.min(used, total) };
  });

  return (
    <>
      <PageHeader title={`Welcome, ${profile.displayName}`} description="Your storage business at a glance." actions={<StatusBadge status={profile.status} />} />
      {profile.status !== "approved" && (
        <Alert tone={profile.status === "suspended" || profile.status === "rejected" ? "error" : "info"} className="mb-6">
          {profile.status === "pending" ? "Your verification is under review." : "Complete verification to start accepting bookings."}{" "}
          <Link href="/provider/onboarding" className="font-medium underline">
            Go to verification
          </Link>
        </Alert>
      )}
      {toApprove > 0 && (
        <Alert tone="warning" className="mb-6">
          {toApprove} collection request{toApprove === 1 ? " is" : "s are"} waiting for you.{" "}
          <Link href="/provider/collections?status=requested" className="font-medium underline">
            Review collections
          </Link>
        </Alert>
      )}

      <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Live listings" value={approved.length} icon={Warehouse} hint={pending ? `${pending} awaiting review` : drafts ? `${drafts} in draft` : undefined} />
        <StatCard label="Units in use today" value={capacity ? `${usedToday} / ${capacity}` : 0} icon={Boxes} hint={capacity ? `${Math.round((usedToday / capacity) * 100)}% occupied` : "Add a live listing to start"} />
        <StatCard label="Not yet paid out" value={formatNaira(earnings.unsettled.net + earnings.processing.net)} icon={Wallet} hint={earnings.processing.count ? `${earnings.processing.count} payments in a payout being prepared` : undefined} />
        <StatCard label="Collections waiting" value={toApprove} icon={ClipboardCheck} hint={`${locations} active location${locations === 1 ? "" : "s"}`} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-4">
            <div>
              <CardTitle>Next two weeks</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">Units reserved each day across your live listings.</p>
            </div>
            {capacity > 0 && <p className="tnum shrink-0 text-sm text-muted-foreground">Peak {busiest} of {capacity}</p>}
          </CardHeader>
          <CardContent>
            {capacity === 0 ? (
              <p className="text-sm text-muted-foreground">Occupancy appears here once you have an approved listing.</p>
            ) : (
              <ol className="grid grid-cols-7 gap-1.5 sm:grid-cols-14" aria-label="Units reserved per day">
                {days.map((d, i) => {
                  const pct = Math.min(100, Math.round((d.used / capacity) * 100));
                  return (
                    <li key={d.day.toISOString()} className="flex flex-col items-center gap-1.5">
                      <div className="relative h-24 w-full overflow-hidden rounded-lg bg-sand" title={`${d.used} of ${capacity} units`}>
                        <div className={cn("absolute inset-x-0 bottom-0 rounded-t-[4px] transition-[height] duration-700 ease-(--ease-out-quint)", pct >= 90 ? "bg-brass" : "bg-emerald")} style={{ height: `${Math.max(pct, d.used ? 6 : 0)}%` }} />
                      </div>
                      <span className={cn("text-[0.68rem] leading-tight text-muted-foreground", i === 0 && "font-semibold text-foreground")}>{i === 0 ? "Today" : DAY_FMT.format(d.day)}</span>
                      <span className="sr-only">{d.used} of {capacity} units reserved</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Arriving soon</CardTitle>
            <Link href="/provider/bookings" className="text-sm font-medium text-primary hover:underline">
              All bookings
            </Link>
          </CardHeader>
          <CardContent>
            {arrivals.length === 0 ? (
              <p className="text-sm text-muted-foreground">No confirmed bookings start in the next two weeks.</p>
            ) : (
              <ul className="divide-y divide-border">
                {arrivals.map((b) => (
                  <li key={b._id.toString()}>
                    <Link href={`/provider/bookings/${b._id.toString()}`} className="group flex items-center gap-3 py-3">
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
                        <CalendarDays className="size-4" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{(b.listing as unknown as { title: string } | null)?.title ?? b.reference}</span>
                        <span className="block text-xs text-muted-foreground">
                          {formatDate(b.startDate)} · {durationText(b.durationUnit, b.durationCount)} · {b.fulfilment === "pickup" ? "We collect" : "Drop-off"}
                        </span>
                      </span>
                      <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>Capacity by listing</CardTitle>
            <Link href="/provider/listings" className="text-sm font-medium text-primary hover:underline">
              Manage listings
            </Link>
          </CardHeader>
          <CardContent>
            {perListing.length === 0 ? (
              <div className="flex flex-wrap gap-2">
                {locations === 0 && (
                  <Button asChild>
                    <Link href="/provider/locations/new">Add a location</Link>
                  </Button>
                )}
                <Button asChild variant={locations === 0 ? "outline" : "default"}>
                  <Link href="/provider/listings/new">Create a listing</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href="/provider/onboarding">
                    <ShieldCheck aria-hidden /> Verification
                  </Link>
                </Button>
              </div>
            ) : (
              <ul className="space-y-4">
                {perListing.map((l) => {
                  const pct = l.total ? Math.round((l.used / l.total) * 100) : 0;
                  return (
                    <li key={l.id}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="truncate font-medium">{l.title}</span>
                        <span className="tnum shrink-0 text-muted-foreground">
                          {l.used} / {l.total} in use
                        </span>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-sand" role="meter" aria-valuemin={0} aria-valuemax={l.total} aria-valuenow={l.used} aria-label={`${l.title} occupancy`}>
                        <div className={cn("h-full rounded-full", pct >= 90 ? "bg-brass" : "bg-emerald")} style={{ width: `${pct}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent notifications</CardTitle>
          </CardHeader>
          <CardContent>
            {notes.length === 0 ? (
              <p className="text-sm text-muted-foreground">You’re all caught up.</p>
            ) : (
              <ul className="space-y-3 text-sm">
                {notes.map((n) => (
                  <li key={n._id.toString()}>
                    <p className="font-medium">{n.title}</p>
                    <p className="text-muted-foreground">{n.body}</p>
                    <p className="text-xs text-muted-foreground">{formatDate(n.createdAt, true)}</p>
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
