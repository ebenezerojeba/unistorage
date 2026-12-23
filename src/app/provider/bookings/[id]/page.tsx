import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Phone } from "lucide-react";
import { TransportCard, type TransportJob } from "@/components/logistics/transport-card";
import { BookingProblems } from "@/components/dispute/booking-problems";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/feedback";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { durationText } from "@/components/booking/booking-labels";
import { formatNaira } from "@/lib/money";
import { formatDate, formatPercentBps } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { getProviderBooking } from "@/modules/booking/service";
import { getProviderProfileForUser } from "@/modules/provider/service";
import { ProviderInventory } from "@/components/inventory/provider-inventory";

export const metadata: Metadata = { title: "Booking" };

export default async function ProviderBookingPage({ params }: PageProps<"/provider/bookings/[id]">) {
  const { id } = await params;
  const user = await requirePageUser(["provider"], `/provider/bookings/${id}`);
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");
  if (!/^[a-f\d]{24}$/i.test(id)) notFound();
  const data = await getProviderBooking(profile._id.toString(), id);
  if (!data) notFound();
  const { booking: b, customer, items, location, subscription, logistics } = data;
  const p = b.pricing;
  return (
    <>
      <PageHeader title={`Booking ${b.reference}`} description={(b.listing as unknown as { title: string } | null)?.title} actions={<StatusBadge status={b.status} />} />
      {subscription?.status === "past_due" && (
        <Alert tone="warning" className="mb-6" title="Customer's monthly payment is overdue">
          Don&apos;t release belongings until STORESPACE confirms the payment is settled.
        </Alert>
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <ProviderInventory booking={b} units={items.map((i) => ({ id: i._id.toString(), name: i.planSnapshot.name, kind: i.planSnapshot.kind, quantity: i.quantity }))} />
          <Card>
            <CardHeader>
              <CardTitle>Storage booked</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm">
                {formatDate(b.startDate)} – {formatDate(b.endDate)} · {durationText(b.durationUnit, b.durationCount)} · {location ? `${location.name}, ${location.area}` : ""}
              </p>
              <Table>
                <THead>
                  <tr>
                    <TH>Unit</TH>
                    <TH className="text-right">Qty</TH>
                    <TH className="text-right">Line total</TH>
                  </tr>
                </THead>
                <TBody>
                  {items.map((i) => (
                    <TR key={i._id.toString()}>
                      <TD>{i.planSnapshot.name}</TD>
                      <TD className="text-right">{i.quantity}</TD>
                      <TD className="text-right tabular-nums">{formatNaira(i.lineTotalKobo)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
              <dl className="ml-auto max-w-xs space-y-1 text-sm">
                <Row label="Storage charged" value={formatNaira(p.storageSubtotalKobo)} />
                <Row label={`STORESPACE commission (${formatPercentBps(p.commissionBps)})`} value={`− ${formatNaira(p.commissionKobo)}`} />
                <Row label="Your earnings" value={formatNaira(p.providerEarningKobo)} strong />
              </dl>
              <p className="text-xs text-muted-foreground">The commission rate was fixed when the customer booked. Transport fees go to logistics, not to storage earnings.</p>
              {subscription && (
                <p className="text-sm">
                  Paid monthly: {subscription.cyclesPaid} of {subscription.cyclesTotal} months received <StatusBadge status={subscription.status} className="ml-1" />
                </p>
              )}
              {b.customerNotes && (
                <div className="rounded-lg bg-muted/60 p-3 text-sm">
                  <p className="font-medium">Customer note</p>
                  <p className="text-muted-foreground">{b.customerNotes}</p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
        <aside className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Customer</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p className="font-medium">{customer?.name}</p>
              {customer?.phone && (
                <a href={`tel:${customer.phone}`} className="flex items-center gap-1 text-primary">
                  <Phone className="size-3.5" aria-hidden /> {customer.phone}
                </a>
              )}
              <p className="pt-2 text-muted-foreground">{b.fulfilment === "pickup" ? "STORESPACE logistics will bring the items to you." : "The customer will drop the items off."}</p>
            </CardContent>
          </Card>
          <TransportCard jobs={logistics as unknown as TransportJob[]} viewer="provider" booking={b} />
          <BookingProblems viewer="provider" booking={b} />
        </aside>
      </div>
    </>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? "border-t pt-1 font-semibold" : ""}`}>
      <dt className={strong ? "" : "text-muted-foreground"}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
