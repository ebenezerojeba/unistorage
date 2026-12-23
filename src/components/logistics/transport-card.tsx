import { Phone, Truck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/badge";
import { ActionButton } from "@/components/shared/action-button";
import { formatDate } from "@/lib/utils";
import { lagosToday, toDateOnly } from "@/modules/booking/dates";
import { LOGISTICS_TYPE_LABELS, type LogisticsType } from "@/modules/logistics/constants";
import { ReschedulePickupDialog } from "./reschedule-pickup-dialog";

export type TransportJob = {
  _id: { toString(): string };
  reference: string;
  type: LogisticsType;
  status: string;
  preferredDate: Date;
  scheduledFor?: Date | null;
  partner?: unknown;
  cancellationReason?: string | null;
};

const STEP: Record<string, string> = {
  requested: "Waiting for STORESPACE to book a logistics partner.",
  assigned: "A partner is booked.",
  in_transit: "On the way.",
  delivered: "Delivered.",
  completed: "Done.",
  cancelled: "Cancelled.",
};

/** Pickups and return deliveries for a booking, for the customer or the provider. */
export function TransportCard({ jobs, viewer, booking }: { jobs: TransportJob[]; viewer: "customer" | "provider"; booking: { startDate: Date; endDate: Date } }) {
  if (jobs.length === 0) return null;
  const today = lagosToday();
  const min = toDateOnly(booking.startDate > today ? booking.startDate : today);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Truck className="size-4" aria-hidden /> Transport
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {jobs.map((j) => {
          const partner = j.partner as { name?: string; phone?: string } | null | undefined;
          const id = j._id.toString();
          return (
            <div key={id} className="space-y-1.5 border-b pb-3 last:border-0 last:pb-0">
              <p className="flex items-center justify-between gap-2 font-medium">
                {LOGISTICS_TYPE_LABELS[j.type]} <StatusBadge status={j.status} />
              </p>
              <p className="text-muted-foreground">
                {j.scheduledFor ? `Booked for ${formatDate(j.scheduledFor, true)}` : `Preferred: ${formatDate(j.preferredDate)}`} · <span className="font-mono text-xs">{j.reference}</span>
              </p>
              <p className="text-muted-foreground">{j.status === "cancelled" && j.cancellationReason ? `Cancelled: ${j.cancellationReason}` : STEP[j.status]}</p>
              {partner?.name && j.status !== "cancelled" && (
                <p>
                  {partner.name}
                  {partner.phone && (
                    <a href={`tel:${partner.phone}`} className="ml-2 inline-flex items-center gap-1 text-primary">
                      <Phone className="size-3.5" aria-hidden /> {partner.phone}
                    </a>
                  )}
                </p>
              )}
              <div className="flex flex-wrap gap-2 pt-1">
                {viewer === "customer" && j.type === "pickup" && j.status === "requested" && (
                  <ReschedulePickupDialog jobId={id} current={toDateOnly(j.preferredDate)} min={min} max={toDateOnly(booking.endDate)} />
                )}
                {viewer === "customer" && j.type === "return_delivery" && (j.status === "in_transit" || j.status === "delivered") && (
                  <ActionButton
                    endpoint={`/api/logistics/${id}/received`}
                    size="sm"
                    confirm={{ title: "Got everything?", description: "Confirm only once you've checked all your items. If something is missing or damaged, contact STORESPACE instead.", confirmLabel: "Yes, I received them" }}
                    successMessage="Thanks for confirming"
                  >
                    I received my belongings
                  </ActionButton>
                )}
                {viewer === "provider" && j.type === "pickup" && ["assigned", "in_transit", "delivered"].includes(j.status) && (
                  <ActionButton
                    endpoint={`/api/provider/logistics/${id}/received`}
                    size="sm"
                    variant="outline"
                    confirm={{ title: "Confirm the pickup arrived?", description: "Then check in each item with its condition. Checking an item in also confirms receipt.", confirmLabel: "Confirm receipt" }}
                    successMessage="Receipt confirmed"
                  >
                    Confirm receipt
                  </ActionButton>
                )}
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
