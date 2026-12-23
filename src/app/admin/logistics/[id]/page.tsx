import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { KeyRound, Phone } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/feedback";
import { ActionButton } from "@/components/shared/action-button";
import { AssignLogisticsDialog } from "@/components/admin/assign-logistics-dialog";
import { formatNaira } from "@/lib/money";
import { formatDate, humanize } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { lagosToday, toDateOnly } from "@/modules/booking/dates";
import { LOGISTICS_TYPE_LABELS, type LogisticsType } from "@/modules/logistics/constants";
import { coversAddress, getLogisticsForAdmin, listPartners } from "@/modules/logistics/service";

export const metadata: Metadata = { title: "Logistics job" };

export default async function AdminLogisticsJobPage({ params }: PageProps<"/admin/logistics/[id]">) {
  const { id } = await params;
  const admin = await requirePageUser(["admin"], `/admin/logistics/${id}`);
  if (!/^[a-f\d]{24}$/i.test(id)) notFound();
  const [data, partners] = await Promise.all([getLogisticsForAdmin(admin, id), listPartners({ activeOnly: true })]);
  if (!data) notFound();
  const { job: j, collection, items, handover } = data;
  const type = j.type as LogisticsType;
  const customer = j.customer as { name?: string; phone?: string; email?: string } | null;
  const provider = j.provider as { displayName?: string; phone?: string } | null;
  const location = j.location as { name?: string; addressLine?: string; area?: string; city?: string } | null;
  const booking = j.booking as { _id: string; reference?: string; startDate?: Date; endDate?: Date } | null;
  const partner = j.partner as { name?: string; phone?: string; contactName?: string } | null;
  const a = j.address as { line: string; area: string; city: string; state: string; contactPhone: string };
  const preferred = toDateOnly(j.preferredDate > lagosToday() ? j.preferredDate : lagosToday());
  const from = type === "pickup" ? `${a.line}, ${a.area}, ${a.city}` : `${location?.name}: ${location?.addressLine}, ${location?.area}`;
  const to = type === "pickup" ? `${location?.name}: ${location?.addressLine}, ${location?.area}` : `${a.line}, ${a.area}, ${a.city}`;

  return (
    <>
      <PageHeader title={`${LOGISTICS_TYPE_LABELS[type]} ${j.reference}`} description={booking?.reference ? `Booking ${booking.reference}` : undefined} actions={<StatusBadge status={j.status} />} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          {handover && (
            <Alert tone="info" title="Driver's hand-over code">
              <p className="flex items-center gap-2">
                <KeyRound className="size-4" aria-hidden /> <span className="font-mono text-2xl font-semibold tracking-[0.3em]">{handover.code}</span>
              </p>
              <p className="mt-1 text-sm">
                Give this to {partner?.name ?? "the partner"}&apos;s driver only. The provider releases the items against it. Valid until {formatDate(handover.expiresAt, true)}; works once. Viewing it is logged.
              </p>
            </Alert>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Route</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <p>
                <span className="text-muted-foreground">From:</span> {from}
              </p>
              <p>
                <span className="text-muted-foreground">To:</span> {to}
              </p>
              <p>
                <span className="text-muted-foreground">Customer contact on the day:</span>{" "}
                <a href={`tel:${a.contactPhone}`} className="text-primary">
                  {a.contactPhone}
                </a>
              </p>
              <p>
                <span className="text-muted-foreground">Preferred:</span> {formatDate(j.preferredDate)} · <span className="text-muted-foreground">Booked:</span> {j.scheduledFor ? formatDate(j.scheduledFor, true) : "not yet"}
              </p>
              <p>
                <span className="text-muted-foreground">Transport fee paid:</span> {formatNaira(j.feeKobo)}
              </p>
              {items.length > 0 && (
                <div>
                  <p className="text-muted-foreground">Items ({collection?.reference})</p>
                  <ul className="list-inside list-disc">
                    {items.map((i) => (
                      <li key={i._id.toString()}>
                        {i.quantity > 1 ? `${i.quantity} × ` : ""}
                        {i.name} <span className="font-mono text-xs">{i.inventoryRef}</span> · {humanize(i.status)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>History</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="space-y-2 text-sm">
                {j.history.map((h: { status: string; at: Date; note?: string; by?: { name?: string; role?: string } | null }, n: number) => (
                  <li key={n} className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={h.status} /> <span className="text-muted-foreground">{formatDate(h.at, true)}</span>
                    {h.by?.name && <span className="text-muted-foreground">· {h.by.name}</span>}
                    {h.note && <span>· {h.note}</span>}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>
        <aside className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Actions</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {(j.status === "requested" || j.status === "assigned") && (
                <AssignLogisticsDialog
                  jobId={id}
                  reassign={j.status === "assigned"}
                  defaultDate={preferred}
                  partners={partners.map((p) => ({ id: p._id.toString(), name: p.name, covers: coversAddress(p.coverageAreas ?? [], a), areas: (p.coverageAreas ?? []).join(", ") || "anywhere" }))}
                />
              )}
              {type === "pickup" && j.status === "assigned" && (
                <ActionButton endpoint={`/api/admin/logistics/${id}/in-transit`} size="sm" variant="outline" body={{}} successMessage="Marked as collected">
                  Collected from customer
                </ActionButton>
              )}
              {((type === "pickup" && (j.status === "assigned" || j.status === "in_transit")) || (type === "return_delivery" && j.status === "in_transit")) && (
                <ActionButton
                  endpoint={`/api/admin/logistics/${id}/delivered`}
                  size="sm"
                  variant="outline"
                  body={{}}
                  confirm={{ title: "Mark as delivered?", description: type === "pickup" ? "The provider will be asked to confirm receipt." : "The items are marked returned and the customer is asked to confirm.", confirmLabel: "Delivered" }}
                  successMessage="Marked delivered"
                >
                  {type === "pickup" ? "Dropped at facility" : "Delivered to customer"}
                </ActionButton>
              )}
              {j.status === "delivered" && (
                <ActionButton endpoint={`/api/admin/logistics/${id}/complete`} size="sm" variant="outline" body={{}} successMessage="Closed">
                  Close job
                </ActionButton>
              )}
              {(j.status === "requested" || j.status === "assigned") && (
                <ActionButton
                  endpoint={`/api/admin/logistics/${id}/cancel`}
                  size="sm"
                  variant="destructive"
                  confirm={{ title: "Cancel this job?", description: type === "pickup" ? "The storage booking stays; the customer can drop off instead. Refund the transport fee from Payments if appropriate." : "The collection is cancelled and the items stay in storage." }}
                  reason={{ label: "Reason (sent to the customer)", required: true }}
                  successMessage="Cancelled"
                >
                  Cancel job
                </ActionButton>
              )}
              {(j.status === "completed" || j.status === "cancelled") && <p className="text-sm text-muted-foreground">This job is closed.</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>People</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <Person label="Customer" name={customer?.name} phone={customer?.phone} extra={customer?.email} />
              <Person label="Provider" name={provider?.displayName} phone={provider?.phone} />
              <Person label="Partner" name={partner?.name ?? "Not assigned"} phone={partner?.phone} extra={partner?.contactName} />
              {booking && (
                <Link href={`/admin/bookings?q=${booking.reference}`} className="block text-primary underline">
                  Booking {booking.reference}
                </Link>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </>
  );
}

function Person({ label, name, phone, extra }: { label: string; name?: string; phone?: string; extra?: string }) {
  return (
    <div>
      <p className="text-muted-foreground">{label}</p>
      <p className="font-medium">{name ?? "—"}</p>
      {extra && <p className="text-muted-foreground">{extra}</p>}
      {phone && (
        <a href={`tel:${phone}`} className="inline-flex items-center gap-1 text-primary">
          <Phone className="size-3.5" aria-hidden /> {phone}
        </a>
      )}
    </div>
  );
}
