import Link from "next/link";
import { Boxes } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { lagosToday } from "@/modules/booking/dates";
import { listBookingInventory } from "@/modules/inventory/service";
import { CollectionRequest } from "@/modules/collection/model";
import { formatDate } from "@/lib/utils";
import { InventoryList } from "./inventory-list";
import { ItemFormDialog, type BookedUnit } from "./item-form-dialog";
import { ItemStatusDialog } from "./item-status-dialog";
import { InventoryPhotoUpload } from "./photo-upload";
import { MAX_ITEM_PHOTOS, TERMINAL_STATUSES } from "@/modules/inventory/constants";

/** Provider: check-in, the booking's inventory and its open collections. */
export async function ProviderInventory({ booking, units }: { booking: { _id: { toString(): string }; status: string; startDate: Date; endDate: Date }; units: BookedUnit[] }) {
  const id = booking._id.toString();
  const [items, collections] = await Promise.all([
    listBookingInventory(id),
    CollectionRequest.find({ booking: id, status: { $in: ["requested", "approved"] } }).select("reference status collectorName items scheduledFor preferredAt").lean(),
  ]);
  const today = lagosToday();
  const canCheckIn = (booking.status === "confirmed" || booking.status === "active") && today >= booking.startDate && today <= booking.endDate;
  const expected = items.filter((i) => i.status === "expected");
  const held = items.filter((i) => i.status !== "expected");
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Boxes className="size-4" aria-hidden /> Inventory
          </CardTitle>
          <CardDescription>Check in every item you receive and record its condition. The customer sees each record.</CardDescription>
        </div>
        {canCheckIn && <ItemFormDialog mode="checkin" endpoint={`/api/provider/bookings/${id}/inventory`} units={units} label="Check in an item" />}
      </CardHeader>
      <CardContent className="space-y-5">
        {!canCheckIn && (booking.status === "confirmed" || booking.status === "active") && (
          <p className="text-sm text-muted-foreground">{today < booking.startDate ? `Check-in opens on ${formatDate(booking.startDate)}.` : "This booking has ended, so new items can't be checked in."}</p>
        )}
        {collections.map((c) => (
          <Link key={c._id.toString()} href={`/provider/collections/${c._id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm hover:bg-amber-100">
            <span>
              Collection <span className="font-mono">{c.reference}</span>: {c.items.length} item(s) for {c.collectorName}
              {c.scheduledFor || c.preferredAt ? ` · ${formatDate(c.scheduledFor ?? c.preferredAt, true)}` : ""}
            </span>
            <StatusBadge status={c.status} />
          </Link>
        ))}
        {expected.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium">The customer says they&apos;re bringing</p>
            <InventoryList
              items={expected}
              actions={(r) =>
                canCheckIn ? (
                  <ItemFormDialog
                    mode="checkin"
                    endpoint={`/api/provider/bookings/${id}/inventory`}
                    units={units}
                    label="Check in"
                    variant="outline"
                    prefill={{ expectedId: r._id.toString(), name: r.name, category: r.category, quantity: r.quantity, description: r.description ?? "", bookingItem: (r as { bookingItem?: { toString(): string } }).bookingItem?.toString() }}
                  />
                ) : null
              }
            />
          </div>
        )}
        {held.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing checked in yet.</p>
        ) : (
          <InventoryList
            items={held}
            showSlot
            actions={(r) =>
              TERMINAL_STATUSES.includes(r.status as never) ? null : (
                <>
                  {r.photoCount < MAX_ITEM_PHOTOS && <InventoryPhotoUpload recordId={r._id.toString()} />}
                  <ItemStatusDialog recordId={r._id.toString()} name={r.name} status={r.status as never} />
                </>
              )
            }
          />
        )}
      </CardContent>
    </Card>
  );
}
