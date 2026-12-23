import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/feedback";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ActionButton } from "@/components/shared/action-button";
import { RefundDialog } from "@/components/admin/refund-dialog";
import { PAYMENT_PURPOSE_LABELS, durationText } from "@/components/booking/booking-labels";
import { formatNaira } from "@/lib/money";
import { formatDate, formatPercentBps, humanize } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { getBookingForAdmin } from "@/modules/booking/admin";
import { refundableKobo } from "@/modules/payment/service";

export const metadata: Metadata = { title: "Booking" };

type Person = { _id: { toString(): string }; name?: string; displayName?: string; email?: string; phone?: string } | null;

export default async function AdminBookingPage({ params }: PageProps<"/admin/bookings/[id]">) {
  const { id } = await params;
  await requirePageUser(["admin"]);
  if (!/^[a-f\d]{24}$/i.test(id)) notFound();
  const data = await getBookingForAdmin(id);
  if (!data) notFound();
  const { booking: b, items, payments, subscription, inventory, collections, logistics, disputes } = data;
  const customer = b.customer as unknown as Person;
  const provider = b.provider as unknown as Person;
  const listing = b.listing as unknown as { title: string; slug: string } | null;
  const withProvider = inventory.filter((i) => !["expected", "released", "returned"].includes(i.status)).length;
  const cancellable = (b.status === "confirmed" || b.status === "active") && withProvider === 0;
  return (
    <>
      <PageHeader title={`Booking ${b.reference}`} description={`${listing?.title ?? ""} · ${formatDate(b.startDate)} – ${formatDate(b.endDate)}`} actions={<StatusBadge status={b.status} />} />
      {b.status === "cancelled" && (
        <Alert tone="info" className="mb-6">
          Cancelled {formatDate(b.cancelledAt, true)}: {b.cancellationReason}
        </Alert>
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Price snapshot</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              {items.map((i) => (
                <p key={i._id.toString()} className="flex justify-between">
                  <span>
                    {i.quantity} × {i.planSnapshot.name} <StatusBadge status={i.reservationState} />
                  </span>
                  <span className="tabular-nums">{formatNaira(i.lineTotalKobo)}</span>
                </p>
              ))}
              <p className="text-muted-foreground">
                {durationText(b.durationUnit, b.durationCount)} · {humanize(b.billingMode)} · {b.fulfilment === "pickup" ? "pickup" : "drop-off"}
                {b.returnDelivery ? " · return delivery" : ""}
              </p>
              <p className="flex justify-between border-t pt-1">
                <span>Storage</span>
                <span className="tabular-nums">{formatNaira(b.pricing.storageSubtotalKobo)}</span>
              </p>
              {b.pricing.logisticsFeeKobo > 0 && (
                <p className="flex justify-between">
                  <span>Transport</span>
                  <span className="tabular-nums">{formatNaira(b.pricing.logisticsFeeKobo)}</span>
                </p>
              )}
              <p className="flex justify-between font-semibold">
                <span>Total</span>
                <span className="tabular-nums">{formatNaira(b.pricing.totalKobo)}</span>
              </p>
              <p className="text-muted-foreground">
                Commission {formatPercentBps(b.pricing.commissionBps)} = {formatNaira(b.pricing.commissionKobo)}; provider earns {formatNaira(b.pricing.providerEarningKobo)} (frozen at booking).
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Payments</CardTitle>
            </CardHeader>
            <CardContent>
              {payments.length === 0 ? (
                <p className="text-sm text-muted-foreground">No payments.</p>
              ) : (
                <Table>
                  <THead>
                    <tr>
                      <TH>Payment</TH>
                      <TH className="text-right">Amount</TH>
                      <TH>Status</TH>
                      <TH>Settlement</TH>
                      <TH />
                    </tr>
                  </THead>
                  <TBody>
                    {payments.map((p) => {
                      const left = refundableKobo(p);
                      const st = p.settlement as unknown as { _id: { toString(): string }; reference: string; status: string } | null;
                      return (
                        <TR key={p._id.toString()}>
                          <TD>
                            <p className="whitespace-nowrap font-mono text-xs">{p.reference}</p>
                            <p className="text-xs text-muted-foreground">
                              {PAYMENT_PURPOSE_LABELS[p.purpose]}
                              {p.cycleNumber ? ` ${p.cycleNumber}` : ""} · {formatDate(p.paidAt, true)}
                            </p>
                          </TD>
                          <TD className="text-right tabular-nums">
                            {formatNaira(p.amountKobo)}
                            {p.refundedKobo > 0 && <span className="block text-xs text-muted-foreground">{formatNaira(p.refundedKobo)} refunded</span>}
                          </TD>
                          <TD>
                            <StatusBadge status={p.status} />
                          </TD>
                          <TD className="text-sm">
                            {st ? (
                              <Link href={`/admin/settlements/${st._id}`} className="font-mono text-xs text-primary hover:underline">
                                {st.reference}
                              </Link>
                            ) : (
                              "—"
                            )}
                          </TD>
                          <TD>
                            {(p.status === "success" || p.status === "partially_refunded") && left.total > 0 && (
                              <RefundDialog paymentId={p._id.toString()} reference={p.reference} storageKobo={Math.min(left.storage, left.total)} logisticsKobo={Math.min(left.logistics, left.total)} />
                            )}
                          </TD>
                        </TR>
                      );
                    })}
                  </TBody>
                </Table>
              )}
              {subscription && (
                <p className="mt-3 text-sm text-muted-foreground">
                  Monthly plan: <StatusBadge status={subscription.status} /> {subscription.cyclesPaid}/{subscription.cyclesTotal} months paid
                  {subscription.nextChargeAt ? ` · next charge ${formatDate(subscription.nextChargeAt)}` : ""}
                </p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Belongings</CardTitle>
            </CardHeader>
            <CardContent>
              {inventory.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing recorded.</p>
              ) : (
                <ul className="space-y-1 text-sm">
                  {inventory.map((i) => (
                    <li key={i._id.toString()} className="flex items-center justify-between gap-2">
                      <span>
                        <span className="font-mono text-xs">{i.inventoryRef}</span> {i.quantity > 1 ? `${i.quantity} × ` : ""}
                        {i.name} {i.storageSlot && <span className="text-xs text-muted-foreground">slot {i.storageSlot}</span>}
                      </span>
                      <StatusBadge status={i.status} />
                    </li>
                  ))}
                </ul>
              )}
              {collections.length > 0 && (
                <div className="mt-4 space-y-1 text-sm">
                  <p className="font-medium">Collections</p>
                  {collections.map((c) => (
                    <p key={c._id.toString()} className="flex items-center justify-between gap-2">
                      <span>
                        <span className="font-mono text-xs">{c.reference}</span> {c.method === "return_delivery" ? "delivery" : "in person"} · {c.items.length} item(s) · {c.collectorName}
                      </span>
                      <StatusBadge status={c.status} />
                    </p>
                  ))}
                </div>
              )}
              {logistics.length > 0 && (
                <div className="mt-4 space-y-1 text-sm">
                  <p className="font-medium">Transport</p>
                  {logistics.map((l) => (
                    <Link key={l._id.toString()} href={`/admin/logistics/${l._id}`} className="flex items-center justify-between gap-2 hover:underline">
                      <span>
                        <span className="font-mono text-xs">{l.reference}</span> {humanize(l.type)} · {formatNaira(l.feeKobo)}
                      </span>
                      <StatusBadge status={l.status} />
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
        <aside className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>People</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {customer && (
                <p>
                  Customer:{" "}
                  <Link href={`/admin/users/${customer._id}`} className="text-primary hover:underline">
                    {customer.name}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {customer.email}
                    {customer.phone ? ` · ${customer.phone}` : ""}
                  </span>
                </p>
              )}
              {provider && (
                <p>
                  Provider:{" "}
                  <Link href={`/admin/providers/${provider._id}`} className="text-primary hover:underline">
                    {provider.displayName}
                  </Link>
                  {provider.phone && <span className="block text-xs text-muted-foreground">{provider.phone}</span>}
                </p>
              )}
            </CardContent>
          </Card>
          {disputes.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Disputes</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {disputes.map((d) => (
                  <Link key={d._id.toString()} href={`/admin/disputes/${d._id}`} className="flex items-center justify-between gap-2 rounded-md border p-2 hover:bg-muted">
                    <span className="line-clamp-1">{d.subject}</span>
                    <StatusBadge status={d.status} />
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}
          {(b.status === "confirmed" || b.status === "active") && (
            <Card>
              <CardHeader>
                <CardTitle>Cancel booking</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {cancellable ? (
                  <>
                    <p className="text-muted-foreground">Releases the space, stops monthly charges and cancels open transport. Refund separately from the payments list.</p>
                    <ActionButton endpoint={`/api/admin/bookings/${id}/cancel`} size="sm" variant="destructive" reason={{ label: "Reason (sent to the customer and provider)", required: true }} confirm={{ title: `Cancel ${b.reference}?` }} successMessage="Booking cancelled">
                      Cancel booking
                    </ActionButton>
                  </>
                ) : (
                  <p className="text-muted-foreground">{withProvider} item(s) are still with the provider. They must be collected or returned before this booking can be cancelled.</p>
                )}
              </CardContent>
            </Card>
          )}
          <Link href={`/admin/audit-logs?entityId=${id}`} className="block text-sm text-primary hover:underline">
            Audit history
          </Link>
        </aside>
      </div>
    </>
  );
}
