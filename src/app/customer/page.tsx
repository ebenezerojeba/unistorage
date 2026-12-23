import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { requirePageUser } from "@/modules/auth/session";
import { listNotifications } from "@/modules/notification/service";
import { formatDate } from "@/lib/utils";
import { formatNaira } from "@/lib/money";
import { StatusBadge } from "@/components/ui/badge";
import { listCustomerBookings } from "@/modules/booking/service";
import { Subscription } from "@/modules/subscription/model";

export const metadata: Metadata = { title: "My storage" };

export default async function CustomerHome() {
  const user = await requirePageUser(["customer"]);
  const [notes, recent, pastDue] = await Promise.all([
    listNotifications(user.id, 5),
    listCustomerBookings(user.id, {}, 1, 5),
    Subscription.countDocuments({ customer: user.id, status: "past_due" }),
  ]);
  return (
    <>
      <PageHeader title={`Welcome, ${user.name.split(" ")[0]}`} description="Your bookings and stored belongings." />
      {pastDue > 0 && (
        <Alert tone="warning" className="mb-6">
          A monthly payment is overdue.{" "}
          <Link href="/customer/subscriptions" className="font-medium underline">
            Pay now
          </Link>
        </Alert>
      )}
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
            <CardTitle>Recent bookings</CardTitle>
            <Link href="/customer/bookings" className="text-sm text-primary hover:underline">
              See all
            </Link>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {recent.items.map((b) => (
                <li key={b._id.toString()} className="flex items-center justify-between gap-3 py-2.5">
                  <Link href={`/customer/bookings/${b._id}`} className="min-w-0">
                    <span className="block truncate font-medium text-primary hover:underline">{(b.listing as unknown as { title: string } | null)?.title ?? b.reference}</span>
                    <span className="text-xs text-muted-foreground">
                      {formatDate(b.startDate)} – {formatDate(b.endDate)} · {formatNaira(b.pricing.totalKobo)}
                    </span>
                  </Link>
                  <StatusBadge status={b.status} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Notifications</CardTitle>
        </CardHeader>
        <CardContent>
          {notes.length === 0 ? (
            <p className="text-sm text-muted-foreground">No notifications yet.</p>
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
    </>
  );
}
