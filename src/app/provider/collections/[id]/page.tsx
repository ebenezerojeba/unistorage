import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Phone } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/feedback";
import { ActionButton } from "@/components/shared/action-button";
import { InventoryList } from "@/components/inventory/inventory-list";
import { ApproveCollectionDialog } from "@/components/collection/approve-collection-dialog";
import { ReleaseForm } from "@/components/collection/release-form";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { getProviderCollection } from "@/modules/collection/service";
import { getProviderProfileForUser } from "@/modules/provider/service";

export const metadata: Metadata = { title: "Collection" };

export default async function ProviderCollectionPage({ params }: PageProps<"/provider/collections/[id]">) {
  const { id } = await params;
  const user = await requirePageUser(["provider"], `/provider/collections/${id}`);
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");
  if (!/^[a-f\d]{24}$/i.test(id)) notFound();
  const data = await getProviderCollection(profile._id.toString(), id);
  if (!data) notFound();
  const { request: c, items, pastDue, delivery } = data;
  const isDelivery = c.method === "return_delivery";
  const partner = delivery?.partner as { name?: string; phone?: string } | null | undefined;
  const awaitingDriver = isDelivery && c.status === "approved" && delivery?.status !== "assigned";
  const customer = c.customer as { name?: string; phone?: string } | null;
  const booking = c.booking as { _id: string; reference: string } | null;
  const expired = c.status === "approved" && (!c.codeExpiresAt || new Date(c.codeExpiresAt) <= new Date());

  return (
    <>
      <PageHeader title={`Collection ${c.reference}`} description={booking ? `Booking ${booking.reference}` : undefined} actions={<StatusBadge status={c.status} />} />
      {pastDue && (c.status === "requested" || c.status === "approved") && (
        <Alert tone="warning" className="mb-6" title="Don't release yet">
          The customer&apos;s monthly payment is overdue. Release is blocked until it&apos;s paid.
        </Alert>
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          {awaitingDriver && (
            <Alert tone="info" title="Return delivery approved">
              STORESPACE is booking a logistics partner. You&apos;ll be told who&apos;s coming and when. Don&apos;t hand anything over until then.
            </Alert>
          )}
          {c.status === "approved" && !awaitingDriver && (
            <Card>
              <CardHeader>
                <CardTitle>Release items</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {isDelivery && partner?.name && (
                  <p className="text-sm">
                    Hand the items to the driver from <span className="font-medium">{partner.name}</span>
                    {delivery?.scheduledFor ? ` around ${formatDate(delivery.scheduledFor, true)}` : ""}
                    {partner.phone ? ` (${partner.phone})` : ""}.
                  </p>
                )}
                {expired ? (
                  <Alert tone="warning">{isDelivery ? "The hand-over code has expired. STORESPACE will issue a new one." : "The customer's code has expired. They can get a new one from their booking page."}</Alert>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Code valid until {formatDate(c.codeExpiresAt, true)}.{isDelivery ? "" : " You can also scan the customer's QR code with your phone camera while signed in."}
                  </p>
                )}
                <ReleaseForm requestId={c._id.toString()} collectorName={c.collectorName} driver={isDelivery} />
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Items ({items.length})</CardTitle>
            </CardHeader>
            <CardContent>
              <InventoryList items={items} showSlot />
            </CardContent>
          </Card>
        </div>
        <aside className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Request</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p>
                <span className="text-muted-foreground">Customer:</span> {customer?.name}
              </p>
              {customer?.phone && (
                <a href={`tel:${customer.phone}`} className="flex items-center gap-1 text-primary">
                  <Phone className="size-3.5" aria-hidden /> {customer.phone}
                </a>
              )}
              <p>
                <span className="text-muted-foreground">{isDelivery ? "Method:" : "Collector:"}</span> <span className="font-medium">{isDelivery ? "Return delivery by STORESPACE" : c.collectorName}</span>
              </p>
              <p>
                <span className="text-muted-foreground">When:</span>{" "}
                {c.scheduledFor ? formatDate(c.scheduledFor, true) : c.preferredAt ? `${formatDate(c.preferredAt, true)} (requested)` : "Any time during opening hours"}
              </p>
              {c.customerNote && <p className="rounded-md bg-muted/60 p-2">{c.customerNote}</p>}
              {c.status === "completed" && (
                <p className="pt-2">
                  Released to <span className="font-medium">{c.releasedTo}</span> on {formatDate(c.completedAt, true)}.
                </p>
              )}
              {c.status === "rejected" && <p className="pt-2">Rejected: {c.rejectionReason}</p>}
              {(c.status === "requested" || c.status === "approved") && (
                <div className="flex flex-wrap gap-2 pt-3">
                  {c.status === "requested" && !pastDue && !isDelivery && <ApproveCollectionDialog requestId={c._id.toString()} preferred={c.preferredAt ? formatDate(c.preferredAt, true) : undefined} />}
                  {c.status === "requested" && !pastDue && isDelivery && (
                    <ActionButton
                      endpoint={`/api/provider/collections/${c._id}/approve`}
                      size="sm"
                      body={{}}
                      confirm={{ title: "Approve return delivery?", description: "STORESPACE will book a logistics partner. You'll hand the items to the driver against a hand-over code.", confirmLabel: "Approve" }}
                      successMessage="Approved"
                    >
                      Approve
                    </ActionButton>
                  )}
                  <ActionButton
                    endpoint={`/api/provider/collections/${c._id}/reject`}
                    variant="outline"
                    size="sm"
                    confirm={{ title: "Reject this collection?", description: "The items stay in storage and any code stops working. Tell the customer why.", confirmLabel: "Reject" }}
                    reason={{ label: "Reason (sent to the customer)", required: true }}
                    successMessage="Collection rejected"
                  >
                    Reject
                  </ActionButton>
                </div>
              )}
              {booking && (
                <Link href={`/provider/bookings/${booking._id}`} className="block pt-2 text-primary underline">
                  View booking
                </Link>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </>
  );
}
