import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { FilterTabs, Pagination } from "@/components/shared/filter-tabs";
import { durationText } from "@/components/booking/booking-labels";
import { formatNaira } from "@/lib/money";
import { oneOf, pageParam } from "@/lib/search-params";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { BOOKING_STATUSES } from "@/modules/booking/model";
import { listCustomerBookings } from "@/modules/booking/service";

export const metadata: Metadata = { title: "My bookings" };

export default async function CustomerBookingsPage({ searchParams }: PageProps<"/customer/bookings">) {
  const user = await requirePageUser(["customer"]);
  const q = await searchParams;
  const status = oneOf(q.status, BOOKING_STATUSES);
  const page = pageParam(q.page);
  const { items, total, pageSize } = await listCustomerBookings(user.id, { status }, page);
  return (
    <>
      <PageHeader title="My bookings" actions={<Button asChild size="sm"><Link href="/search">Book storage</Link></Button>} />
      <FilterTabs
        basePath="/customer/bookings"
        current={status}
        options={[{ label: "All" }, { value: "pending_payment", label: "Awaiting payment" }, { value: "confirmed", label: "Confirmed" }, { value: "active", label: "In storage" }, { value: "completed", label: "Completed" }, { value: "cancelled", label: "Cancelled" }, { value: "expired", label: "Expired" }]}
      />
      {items.length === 0 ? (
        <EmptyState icon={CalendarCheck} title="No bookings here" description="When you book storage, it shows up here." action={<Button asChild><Link href="/search">Find storage</Link></Button>} />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Booking</TH>
              <TH>Dates</TH>
              <TH className="text-right">Total</TH>
              <TH>Status</TH>
            </tr>
          </THead>
          <TBody>
            {items.map((b) => {
              const listing = b.listing as unknown as { title: string } | null;
              return (
                <TR key={b._id.toString()}>
                  <TD>
                    <Link href={`/customer/bookings/${b._id}`} className="font-medium text-primary hover:underline">
                      {listing?.title ?? "Storage booking"}
                    </Link>
                    <p className="text-xs text-muted-foreground">{b.reference}</p>
                  </TD>
                  <TD className="text-sm">
                    {formatDate(b.startDate)} – {formatDate(b.endDate)}
                    <p className="text-xs text-muted-foreground">{durationText(b.durationUnit, b.durationCount)}{b.billingMode === "monthly_recurring" ? " · paid monthly" : ""}</p>
                  </TD>
                  <TD className="text-right tabular-nums">{formatNaira(b.pricing.totalKobo)}</TD>
                  <TD>
                    <StatusBadge status={b.status} />
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      <Pagination basePath="/customer/bookings" page={page} pageSize={pageSize} total={total} params={{ status }} />
    </>
  );
}
