import { Package, PackageOpen } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/feedback";
import { ActionButton } from "@/components/shared/action-button";
import { CollectionRequestDialog } from "@/components/collection/collection-request-dialog";
import { formatDate } from "@/lib/utils";
import { addDays, lagosToday, toDateOnly } from "@/modules/booking/dates";
import { DAY_NAMES } from "@/modules/storage/constants";
import { COLLECTABLE_STATUSES, type InventoryStatus } from "@/modules/inventory/constants";
import { listBookingInventory } from "@/modules/inventory/service";
import { listCustomerCollections } from "@/modules/collection/service";
import { InventoryList } from "./inventory-list";
import { ItemFormDialog, type BookedUnit } from "./item-form-dialog";
import { PhotoItemsDialog } from "@/components/ai/photo-items-dialog";
import { photoRecognitionStatus } from "@/modules/ai/usage";

type Hours = { day: number; open?: string | null; close?: string | null; closed?: boolean | null }[];
export function hoursSummary(hours: Hours | undefined) {
  const open = (hours ?? []).filter((h) => !h.closed && h.open && h.close).sort((a, b) => a.day - b.day);
  return open.length ? open.map((h) => `${DAY_NAMES[h.day]!.slice(0, 3)} ${h.open}–${h.close}`).join(", ") : "the provider's opening hours";
}

/** The customer's items in this booking and their collections, with the one-time code when it's ready. */
export async function CustomerBelongings({
  customerId,
  booking,
  units,
  customerName,
  hours,
  pastDue,
}: {
  customerId: string;
  booking: { _id: { toString(): string }; status: string; confirmedAt?: Date | null; returnDelivery?: boolean | null; pickupAddress?: { line: string; area: string; city: string; state: string; contactPhone: string } | null };
  units: BookedUnit[];
  customerName: string;
  hours?: Hours;
  pastDue: boolean;
}) {
  if (!booking.confirmedAt) return null;
  const id = booking._id.toString();
  const [items, collections, ai] = await Promise.all([listBookingInventory(id), listCustomerCollections(customerId, id), photoRecognitionStatus()]);
  const running = booking.status === "confirmed" || booking.status === "active";
  const collectable = items.filter((i) => COLLECTABLE_STATUSES.includes(i.status as InventoryStatus));
  const openCollections = collections.filter((c) => c.status === "requested" || c.status === "approved");
  const deliveryUsed = collections.some((c) => c.method === "return_delivery" && ["requested", "approved", "completed"].includes(c.status));
  const delivery =
    booking.returnDelivery && !deliveryUsed
      ? { address: booking.pickupAddress ? { line: booking.pickupAddress.line, area: booking.pickupAddress.area, city: booking.pickupAddress.city, state: booking.pickupAddress.state, contactPhone: booking.pickupAddress.contactPhone } : undefined, minDate: toDateOnly(addDays(lagosToday(), 1)) }
      : undefined;

  return (
    <>
      {openCollections.map((c) => (
        <Card key={c._id.toString()} className="border-primary/40">
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              <PackageOpen className="size-4" aria-hidden /> Collection {c.reference} <StatusBadge status={c.status} />
            </CardTitle>
            <CardDescription>
              {c.method === "return_delivery" ? "Return delivery: " : ""}
              {c.items.length} item(s) for {c.collectorName} ·{" "}
              {c.scheduledFor ? formatDate(c.scheduledFor, true) : c.preferredAt ? `asked for ${formatDate(c.preferredAt, c.method !== "return_delivery")}` : `any time: ${hoursSummary(hours)}`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {c.status === "requested" && (
              <p className="text-sm text-muted-foreground">
                {c.method === "return_delivery" ? "Waiting for the provider to approve. STORESPACE then books a delivery partner." : "Waiting for the provider to approve. You'll get your collection code here once they do."}
              </p>
            )}
            {c.method === "return_delivery" && c.status === "approved" && (
              <p className="text-sm text-muted-foreground">Approved. The delivery partner and time are shown under Transport. The driver shows the provider a hand-over code; you don&apos;t need one.</p>
            )}
            {c.credential && (
              <div className="flex flex-col items-center gap-4 rounded-lg border bg-muted/40 p-4 sm:flex-row sm:items-start">
                <div className="size-44 shrink-0 rounded-md bg-white p-1 [&>svg]:size-full" role="img" aria-label="Collection QR code" dangerouslySetInnerHTML={{ __html: c.credential.qrSvg }} />
                <div className="space-y-2 text-center sm:text-left">
                  <p className="text-sm text-muted-foreground">Your one-time collection code</p>
                  <p className="font-mono text-3xl font-semibold tracking-[0.3em]">{c.credential.code}</p>
                  <p className="text-sm">Valid until {formatDate(c.credential.expiresAt, true)}. Works once.</p>
                  <p className="text-xs text-muted-foreground">
                    Only show the code or QR code at the counter when you&apos;re handed your items. STORESPACE and the provider will never ask for it by phone. Whoever collects needs an ID matching
                    &quot;{c.collectorName}&quot;.
                  </p>
                </div>
              </div>
            )}
            {c.codeExpired && (
              <Alert tone="warning" title="Your code has expired or was blocked">
                Get a new code when you&apos;re ready to collect. The old one stops working.
              </Alert>
            )}
            <div className="flex flex-wrap gap-2">
              {c.status === "approved" && c.method === "in_person" && (
                <ActionButton
                  endpoint={`/api/collections/${c._id}/reissue`}
                  size="sm"
                  variant={c.codeExpired ? "default" : "outline"}
                  confirm={c.codeExpired ? undefined : { title: "Get a new code?", description: "Your current code and QR code will stop working.", confirmLabel: "Get new code" }}
                  successMessage="New code ready"
                >
                  Get a new code
                </ActionButton>
              )}
              <ActionButton
                endpoint={`/api/collections/${c._id}/cancel`}
                size="sm"
                variant="ghost"
                confirm={{ title: "Cancel this collection?", description: "Your items stay in storage and the code stops working.", confirmLabel: "Cancel collection" }}
                successMessage="Collection cancelled"
              >
                Cancel collection
              </ActionButton>
            </div>
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Package className="size-4" aria-hidden /> Your belongings
            </CardTitle>
            <CardDescription>Every item the provider checks in gets a record here, with its condition on arrival and photos.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            {running && <ItemFormDialog mode="declare" endpoint={`/api/bookings/${id}/inventory`} units={units} label="Add an item" variant="outline" />}
            {running && ai.available && <PhotoItemsDialog bookingId={id} units={units} />}
            {collectable.length > 0 && !pastDue && (
              <CollectionRequestDialog
                bookingId={id}
                defaultCollector={customerName}
                hours={hoursSummary(hours)}
                delivery={delivery}
                items={collectable.map((i) => ({ id: i._id.toString(), name: i.name, quantity: i.quantity, inventoryRef: i.inventoryRef, status: i.status }))}
              />
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {pastDue && collectable.length > 0 && (
            <Alert tone="warning" title="Collection is paused">
              Your monthly payment is overdue. Pay it from Monthly payments, then you can request collection.
            </Alert>
          )}
          {delivery && collectable.length > 0 && !pastDue && (
            <p className="text-sm text-muted-foreground">
              Return delivery is included in this booking. Choose &ldquo;Deliver them to me&rdquo; when you request your belongings.
            </p>
          )}
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nothing checked in yet. {running ? "List what you're bringing so the provider can check it in quickly, or they'll record it when it arrives." : ""}
            </p>
          ) : (
            <InventoryList
              items={items}
              actions={(r) =>
                r.status === "expected" && (r as { createdByRole?: string }).createdByRole === "customer" ? (
                  <ActionButton endpoint={`/api/inventory/${r._id}`} method="DELETE" size="sm" variant="ghost" successMessage="Removed">
                    Remove
                  </ActionButton>
                ) : null
              }
            />
          )}
          {collections.some((c) => c.status === "completed" || c.status === "rejected") && (
            <div className="space-y-1 border-t pt-3 text-sm">
              <p className="font-medium">Past collections</p>
              {collections
                .filter((c) => c.status === "completed" || c.status === "rejected" || c.status === "cancelled")
                .map((c) => (
                  <p key={c._id.toString()} className="flex flex-wrap items-center gap-2 text-muted-foreground">
                    <span className="font-mono text-xs">{c.reference}</span> <StatusBadge status={c.status} />
                    {c.status === "completed" && `${c.items.length} item(s) released to ${c.releasedTo} on ${formatDate(c.completedAt, true)}`}
                    {c.status === "rejected" && c.rejectionReason}
                  </p>
                ))}
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
}
