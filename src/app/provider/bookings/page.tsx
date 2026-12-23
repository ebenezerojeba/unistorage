import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { FilterTabs, Pagination } from "@/components/shared/filter-tabs";
import { durationText } from "@/components/booking/booking-labels";
import { formatNaira } from "@/lib/money";
import { oneOf, pageParam } from "@/lib/search-params";
import { formatDate, humanize } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { listProviderBookings } from "@/modules/booking/service";
import { getProviderProfileForUser } from "@/modules/provider/service";

export const metadata: Metadata = { title: "Bookings" };

const STATUSES = ["confirmed", "active", "completed", "cancelled"] as const;

export default async function ProviderBookingsPage({ searchParams }: PageProps<"/provider/bookings">) {
  const user = await requirePageUser(["provider"]);
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");
  const q = await searchParams;
  const status = oneOf(q.status, STATUSES);
  const page = pageParam(q.page);
  const { items, total, pageSize } = await listProviderBookings(profile._id.toString(), { status }, page);
  return (
    <>
      <PageHeader title="Bookings" description="Paid bookings at your locations, soonest first. Unpaid checkouts don't appear here." />
      <FilterTabs basePath="/provider/bookings" current={status} options={[{ label: "All" }, { value: "confirmed", label: "Upcoming" }, { value: "active", label: "In storage" }, { value: "completed", label: "Completed" }, { value: "cancelled", label: "Cancelled" }]} />
      {items.length === 0 ? (
        <EmptyState icon={CalendarCheck} title="No bookings yet" description="When a customer pays for one of your listings, the booking appears here." />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Customer</TH>
              <TH>Listing</TH>
              <TH>Dates</TH>
              <TH>Arrival</TH>
              <TH className="text-right">Your earnings</TH>
              <TH>Status</TH>
            </tr>
          </THead>
          <TBody>
            {items.map((b) => (
              <TR key={b._id.toString()}>
                <TD>
                  <Link href={`/provider/bookings/${b._id}`} className="font-medium text-primary hover:underline">
                    {(b.customer as unknown as { name: string } | null)?.name ?? "Customer"}
                  </Link>
                  <p className="text-xs text-muted-foreground">{b.reference}</p>
                </TD>
                <TD className="text-sm">{(b.listing as unknown as { title: string } | null)?.title}</TD>
                <TD className="text-sm">
                  {formatDate(b.startDate)} – {formatDate(b.endDate)}
                  <p className="text-xs text-muted-foreground">{durationText(b.durationUnit, b.durationCount)}</p>
                </TD>
                <TD className="text-sm">{humanize(b.fulfilment)}</TD>
                <TD className="text-right tabular-nums">{formatNaira(b.pricing.providerEarningKobo)}</TD>
                <TD>
                  <StatusBadge status={b.status} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination basePath="/provider/bookings" page={page} pageSize={pageSize} total={total} params={{ status }} />
    </>
  );
}
