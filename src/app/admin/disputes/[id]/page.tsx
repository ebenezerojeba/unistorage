import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { ActionButton } from "@/components/shared/action-button";
import { RefundDialog } from "@/components/admin/refund-dialog";
import { DisputeView } from "@/components/dispute/dispute-view";
import { PAYMENT_PURPOSE_LABELS } from "@/components/booking/booking-labels";
import { formatNaira } from "@/lib/money";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { getDispute } from "@/modules/dispute/service";
import { refundableKobo } from "@/modules/payment/service";

export const metadata: Metadata = { title: "Dispute" };

export default async function AdminDisputePage({ params }: PageProps<"/admin/disputes/[id]">) {
  const { id } = await params;
  const user = await requirePageUser(["admin"]);
  if (!/^[a-f\d]{24}$/i.test(id)) notFound();
  const d = await getDispute({ user }, id);
  if (!d) notFound();
  const open = d.status === "open" || d.status === "investigating";
  return (
    <>
      <PageHeader title={`Dispute ${d.reference}`} description={d.booking ? `Booking ${d.booking.reference}` : undefined} actions={<StatusBadge status={d.status} />} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <DisputeView d={d} canReply />
        <aside className="space-y-6">
          {open && (
            <Card>
              <CardHeader>
                <CardTitle>Decide</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {d.status === "open" && (
                  <ActionButton endpoint={`/api/admin/disputes/${id}/investigate`} size="sm" variant="outline" successMessage="Marked as investigating">
                    Start investigating
                  </ActionButton>
                )}
                <ActionButton endpoint={`/api/admin/disputes/${id}/resolve`} size="sm" reason={{ label: "Outcome (both parties see this)", required: true }} confirm={{ title: "Resolve this dispute", description: "Issue any refund first, from the payments below." }} successMessage="Dispute resolved">
                  Resolve
                </ActionButton>
                <ActionButton endpoint={`/api/admin/disputes/${id}/reject`} size="sm" variant="ghost" reason={{ label: "Why no action is needed (both parties see this)", required: true }} confirm={{ title: "Close without action" }} successMessage="Dispute closed">
                  Close without action
                </ActionButton>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>People</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {d.customer && (
                <p>
                  Customer:{" "}
                  <Link href={`/admin/users/${d.customer.id}`} className="text-primary hover:underline">
                    {d.customer.name}
                  </Link>
                  <span className="block text-xs text-muted-foreground">{d.customer.email}</span>
                </p>
              )}
              {d.provider && (
                <p>
                  Provider:{" "}
                  <Link href={`/admin/providers/${d.provider.id}`} className="text-primary hover:underline">
                    {d.provider.displayName}
                  </Link>
                </p>
              )}
              {d.booking && (
                <p>
                  Booking:{" "}
                  <Link href={`/admin/bookings/${d.booking.id}`} className="font-mono text-xs text-primary hover:underline">
                    {d.booking.reference}
                  </Link>{" "}
                  <StatusBadge status={d.booking.status} />
                  <span className="block text-xs text-muted-foreground">
                    {formatDate(d.booking.startDate)} – {formatDate(d.booking.endDate)}
                  </span>
                </p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Payments on this booking</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {d.payments.length === 0 && <p className="text-muted-foreground">No payments.</p>}
              {d.payments.map((p) => {
                const left = refundableKobo(p);
                return (
                  <div key={p._id.toString()} className="rounded-md border p-2">
                    <p className="flex justify-between gap-2">
                      <span className="font-mono text-xs">{p.reference}</span> <StatusBadge status={p.status} />
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {PAYMENT_PURPOSE_LABELS[p.purpose]} · {formatNaira(p.amountKobo)} · {formatDate(p.paidAt)}
                      {p.refundedKobo > 0 ? ` · ${formatNaira(p.refundedKobo)} refunded` : ""}
                    </p>
                    {open && (p.status === "success" || p.status === "partially_refunded") && left.total > 0 && (
                      <div className="mt-2">
                        <RefundDialog paymentId={p._id.toString()} reference={p.reference} storageKobo={Math.min(left.storage, left.total)} logisticsKobo={Math.min(left.logistics, left.total)} disputeId={d.id} label="Refund for this dispute" />
                      </div>
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>
          <Link href={`/admin/audit-logs?entityId=${id}`} className="block text-sm text-primary hover:underline">
            Audit history
          </Link>
        </aside>
      </div>
    </>
  );
}
