import Link from "next/link";
import { Gavel, Star } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { ReviewForm } from "@/components/review/review-form";
import { InventoryRecord } from "@/modules/inventory/model";
import { listDisputes } from "@/modules/dispute/service";
import { reviewForBooking } from "@/modules/review/service";
import { ReportProblemDialog } from "./report-problem-dialog";

/**
 * Booking sidebar card: problem reports for this booking (and a way to open
 * one), plus the customer's review once the booking has started.
 */
export async function BookingProblems({ viewer, booking }: { viewer: "customer" | "provider"; booking: { _id: { toString(): string }; status: string; paymentState: string } }) {
  const id = booking._id.toString();
  const paid = booking.paymentState !== "unpaid";
  const [{ items: disputes }, items, review] = await Promise.all([
    listDisputes({ booking: id }, 1, 10),
    paid ? InventoryRecord.find({ booking: id, status: { $ne: "expected" } }).select("inventoryRef name").lean() : Promise.resolve([]),
    viewer === "customer" ? reviewForBooking(id) : Promise.resolve(null),
  ]);
  const base = viewer === "customer" ? "/customer/disputes" : "/provider/disputes";
  const canReview = viewer === "customer" && !review && (booking.status === "active" || booking.status === "completed");
  if (!paid && disputes.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Gavel className="size-4" aria-hidden /> Problems{viewer === "customer" ? " & review" : ""}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {disputes.map((d) => (
          <Link key={d._id.toString()} href={`${base}/${d._id}`} className="flex items-center justify-between gap-2 rounded-md border p-2 hover:bg-muted">
            <span className="line-clamp-1">{d.subject}</span>
            <StatusBadge status={d.status} />
          </Link>
        ))}
        {paid && (
          <ReportProblemDialog
            endpoint={viewer === "customer" ? `/api/bookings/${id}/disputes` : `/api/provider/bookings/${id}/disputes`}
            detailBase={base}
            items={items.map((i) => ({ id: i._id.toString(), name: i.name, inventoryRef: i.inventoryRef }))}
          />
        )}
        {viewer === "customer" && review && (
          <div className="border-t pt-3">
            <p className="flex items-center gap-1 font-medium">
              <Star className="size-3.5 fill-amber-400 text-amber-400" aria-hidden /> You rated this {review.rating}/5
            </p>
            {review.comment && <p className="mt-1 text-muted-foreground">{review.comment}</p>}
            {review.status === "hidden" && <p className="mt-1 text-xs text-muted-foreground">This review isn&apos;t shown publicly.</p>}
          </div>
        )}
        {canReview && (
          <div className="border-t pt-3">
            <p className="mb-2 font-medium">How was it?</p>
            <ReviewForm bookingId={id} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
