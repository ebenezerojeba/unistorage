import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Clock, MapPin, Phone } from "lucide-react";
import { TransportCard, type TransportJob } from "@/components/logistics/transport-card";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/feedback";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ActionButton } from "@/components/shared/action-button";
import { CheckoutButton } from "@/components/booking/checkout-button";
import { PAYMENT_PURPOSE_LABELS, durationText } from "@/components/booking/booking-labels";
import { formatNaira } from "@/lib/money";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { getCustomerBooking } from "@/modules/booking/service";
import { DAY_NAMES } from "@/modules/storage/constants";
import { CustomerBelongings } from "@/components/inventory/customer-belongings";
import { BookingProblems } from "@/components/dispute/booking-problems";

export const metadata: Metadata = { title: "Booking" };

export default async function CustomerBookingPage({ params }: PageProps<"/customer/bookings/[id]">) {
  const { id } = await params;
  const user = await requirePageUser(["customer"], `/customer/bookings/${id}`);
  if (!/^[a-f\d]{24}$/i.test(id)) notFound();
  const data = await getCustomerBooking(user.id, id);
  if (!data) notFound();
  const { booking: b, items, location, showAddress, provider, payments, subscription, logistics } = data;
  const listing = b.listing as unknown as { title: string; slug: string } | null;
  const p = b.pricing;
  const unpaid = b.paymentState === "unpaid" && (b.status === "pending_payment" || b.status === "expired");
  const holdLive = b.status === "pending_payment" && b.holdExpiresAt && new Date(b.holdExpiresAt) > new Date();

  return (
    <>
      <PageHeader title={listing?.title ?? "Booking"} description={`Booking ${b.reference}`} actions={<StatusBadge status={b.status} />} />

      {unpaid && (
        <Alert tone="warning" className="mb-6" title={holdLive ? "Waiting for your payment" : "Your hold has expired"}>
          <p>
            {holdLive
              ? `We're holding your space until ${formatDate(b.holdExpiresAt, true)}. Pay now to confirm it.`
              : "We released the space because payment wasn't completed in time. If it's still free, you can pay now to book it."}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <CheckoutButton endpoint={`/api/bookings/${b._id}/pay`} size="sm">
              Pay {formatNaira(p.firstChargeKobo)}
            </CheckoutButton>
            <ActionButton
              endpoint={`/api/bookings/${b._id}/cancel`}
              variant="outline"
              size="sm"
              confirm={{ title: "Cancel this booking?", description: "Your space will be released. Nothing has been charged.", confirmLabel: "Cancel booking" }}
              successMessage="Booking cancelled"
            >
              Cancel booking
            </ActionButton>
          </div>
        </Alert>
      )}
      {b.status === "cancelled" && b.cancellationReason && (
        <Alert tone="info" className="mb-6">
          Cancelled {formatDate(b.cancelledAt)}: {b.cancellationReason}.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>What you booked</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm">
                {formatDate(b.startDate)} – {formatDate(b.endDate)} · {durationText(b.durationUnit, b.durationCount)} ·{" "}
                {b.fulfilment === "pickup" ? "We pick up from you" : "You drop off"}
                {b.returnDelivery ? " · return delivery" : ""}
              </p>
              <Table>
                <THead>
                  <tr>
                    <TH>Unit</TH>
                    <TH className="text-right">Qty</TH>
                    <TH className="text-right">Price each</TH>
                    <TH className="text-right">Total</TH>
                  </tr>
                </THead>
                <TBody>
                  {items.map((i) => (
                    <TR key={i._id.toString()}>
                      <TD>{i.planSnapshot.name}</TD>
                      <TD className="text-right">{i.quantity}</TD>
                      <TD className="text-right tabular-nums">{formatNaira(i.planSnapshot.unitPriceKobo)}</TD>
                      <TD className="text-right tabular-nums">{formatNaira(i.lineTotalKobo)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
              <dl className="ml-auto max-w-xs space-y-1 text-sm">
                <Line label="Storage" value={p.storageSubtotalKobo} />
                {p.pickupFeeKobo > 0 && <Line label="Pickup (transport)" value={p.pickupFeeKobo} />}
                {p.returnDeliveryFeeKobo > 0 && <Line label="Return delivery (transport)" value={p.returnDeliveryFeeKobo} />}
                <Line label="Total" value={p.totalKobo} strong />
              </dl>
              {b.customerNotes && <p className="text-sm text-muted-foreground">Your note: {b.customerNotes}</p>}
            </CardContent>
          </Card>

          <CustomerBelongings
            customerId={user.id}
            booking={b}
            customerName={user.name}
            pastDue={subscription?.status === "past_due"}
            hours={location && "openingHours" in location ? (location.openingHours as { day: number; open?: string; close?: string; closed?: boolean }[]) : undefined}
            units={items.map((i) => ({ id: i._id.toString(), name: i.planSnapshot.name, kind: i.planSnapshot.kind, quantity: i.quantity }))}
          />

          <Card>
            <CardHeader>
              <CardTitle>Payments</CardTitle>
            </CardHeader>
            <CardContent>
              {payments.length === 0 ? (
                <p className="text-sm text-muted-foreground">No payments yet.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {payments.map((pm) => (
                    <li key={pm._id.toString()} className="flex items-center justify-between gap-3 py-2">
                      <span>
                        {PAYMENT_PURPOSE_LABELS[pm.purpose]}
                        {pm.cycleNumber ? ` (month ${pm.cycleNumber})` : ""}
                        <span className="block text-xs text-muted-foreground">
                          {pm.reference} · {formatDate(pm.paidAt ?? pm.createdAt, true)}
                          {pm.refundedKobo > 0 ? ` · ${formatNaira(pm.refundedKobo)} refunded` : ""}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="tabular-nums">{formatNaira(pm.amountKobo)}</span>
                        <StatusBadge status={pm.status} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {subscription && (
                <div className="mt-4 rounded-lg bg-muted/60 p-3 text-sm">
                  <p className="font-medium">
                    Monthly payments: {subscription.cyclesPaid} of {subscription.cyclesTotal} paid <StatusBadge status={subscription.status} className="ml-1" />
                  </p>
                  {subscription.nextChargeAt && subscription.status !== "completed" && (
                    <p className="text-muted-foreground">
                      Next: {formatNaira(subscription.cycleAmountKobo)} on {formatDate(subscription.nextChargeAt)}
                      {subscription.cardLast4 ? ` from your card ending ${subscription.cardLast4}` : ""}.
                    </p>
                  )}
                  <Link href="/customer/subscriptions" className="text-primary underline">
                    Manage monthly payments
                  </Link>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MapPin className="size-4" aria-hidden /> Where
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {location && (
                <>
                  <p className="font-medium">{location.name}</p>
                  {showAddress && "addressLine" in location ? (
                    <p>
                      {String(location.addressLine)}, {location.area}, {location.city}, {location.state}
                      {"landmark" in location && location.landmark ? <span className="block text-muted-foreground">Landmark: {String(location.landmark)}</span> : null}
                    </p>
                  ) : (
                    <p className="text-muted-foreground">
                      {location.area}, {location.city}. The full address appears here once your booking is confirmed.
                    </p>
                  )}
                </>
              )}
              {provider && (
                <p className="pt-2">
                  Provider: <span className="font-medium">{provider.displayName}</span>
                  {provider.phone && (
                    <a href={`tel:${provider.phone}`} className="mt-1 flex items-center gap-1 text-primary">
                      <Phone className="size-3.5" aria-hidden /> {provider.phone}
                    </a>
                  )}
                </p>
              )}
              {showAddress && location && "openingHours" in location && Array.isArray(location.openingHours) && location.openingHours.length > 0 && (
                <div className="pt-2">
                  <p className="flex items-center gap-1 font-medium">
                    <Clock className="size-3.5" aria-hidden /> Opening hours
                  </p>
                  <ul className="text-muted-foreground">
                    {(location.openingHours as { day: number; open?: string; close?: string; closed?: boolean }[]).map((h) => (
                      <li key={h.day}>
                        {DAY_NAMES[h.day]}: {h.closed || !h.open ? "Closed" : `${h.open} – ${h.close}`}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </CardContent>
          </Card>
          <TransportCard jobs={logistics as unknown as TransportJob[]} viewer="customer" booking={b} />
          <BookingProblems viewer="customer" booking={b} />
          {listing && (
            <Link href={`/storage/${listing.slug}`} className="block text-sm text-primary underline">
              View listing
            </Link>
          )}
        </aside>
      </div>
    </>
  );
}

function Line({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? "border-t pt-1 font-semibold" : ""}`}>
      <dt className={strong ? "" : "text-muted-foreground"}>{label}</dt>
      <dd className="tabular-nums">{formatNaira(value)}</dd>
    </div>
  );
}
