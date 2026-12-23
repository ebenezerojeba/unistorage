import type { Metadata } from "next";
import Link from "next/link";
import { Repeat } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { CheckoutButton } from "@/components/booking/checkout-button";
import { formatNaira } from "@/lib/money";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { listCustomerSubscriptions } from "@/modules/subscription/service";

export const metadata: Metadata = { title: "Monthly payments" };

export default async function CustomerSubscriptionsPage() {
  const user = await requirePageUser(["customer"]);
  const subs = await listCustomerSubscriptions(user.id);
  const now = new Date();
  return (
    <>
      <PageHeader title="Monthly payments" description="Bookings you pay for month by month. Each month is charged to your saved card on its due date." />
      {subs.length === 0 ? (
        <EmptyState icon={Repeat} title="No monthly payment plans" description="Bookings of 2 months or more can be paid monthly." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {subs.map((s) => {
            const booking = s.booking as unknown as { _id: string; reference: string; startDate: Date; endDate: Date } | null;
            const due = s.status === "past_due" || (s.status === "pending_authorization" && s.nextChargeAt && s.nextChargeAt <= now);
            return (
              <Card key={s._id.toString()}>
                <CardHeader className="flex-row items-start justify-between gap-2">
                  <CardTitle className="text-base">
                    {booking ? (
                      <Link href={`/customer/bookings/${booking._id}`} className="hover:underline">
                        Booking {booking.reference}
                      </Link>
                    ) : (
                      "Booking"
                    )}
                  </CardTitle>
                  <StatusBadge status={s.status} />
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <p>
                    {formatNaira(s.cycleAmountKobo)} a month · {s.cyclesPaid} of {s.cyclesTotal} months paid
                  </p>
                  {booking && (
                    <p className="text-muted-foreground">
                      {formatDate(booking.startDate)} – {formatDate(booking.endDate)}
                    </p>
                  )}
                  {s.nextChargeAt && s.status !== "completed" && <p>Next payment due {formatDate(s.nextChargeAt)}</p>}
                  {s.cardLast4 && (
                    <p className="text-muted-foreground">
                      Card {s.cardBrand ? `(${s.cardBrand}) ` : ""}ending {s.cardLast4}
                    </p>
                  )}
                  {due && (
                    <Alert tone="warning" title="Payment due">
                      {s.lastFailureReason ? `Last attempt: ${s.lastFailureReason}. ` : ""}Pay by card now. The card you use is saved for the remaining months.
                      <div className="mt-2">
                        <CheckoutButton endpoint={`/api/subscriptions/${s._id}/pay`} size="sm">
                          Pay {formatNaira(s.cycleAmountKobo)} now
                        </CheckoutButton>
                      </div>
                    </Alert>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
