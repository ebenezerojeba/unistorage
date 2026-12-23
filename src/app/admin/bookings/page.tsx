import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FilterTabs, Pagination } from "@/components/shared/filter-tabs";
import { formatNaira } from "@/lib/money";
import { oneOf, pageParam, sp } from "@/lib/search-params";
import { formatDate, formatPercentBps } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { BOOKING_STATUSES } from "@/modules/booking/model";
import { listBookingsForAdmin } from "@/modules/booking/service";

export const metadata: Metadata = { title: "Bookings" };

export default async function AdminBookingsPage({ searchParams }: PageProps<"/admin/bookings">) {
  await requirePageUser(["admin"]);
  const q = await searchParams;
  const status = oneOf(q.status, BOOKING_STATUSES);
  const page = pageParam(q.page);
  const reference = sp(q.q)?.slice(0, 30);
  const { items, total, pageSize } = await listBookingsForAdmin({ status, reference }, page);
  return (
    <>
      <PageHeader title="Bookings" description="Commission is shown as it was frozen when each booking was made." />
      <form className="mb-4 flex max-w-sm gap-2" role="search">
        <Input name="q" defaultValue={reference} placeholder="Booking reference, e.g. BK-7KQ2M9XA" aria-label="Booking reference" />
        <Button type="submit" variant="outline">
          Find
        </Button>
      </form>
      <FilterTabs basePath="/admin/bookings" current={status} options={[{ label: "All" }, ...BOOKING_STATUSES.map((s) => ({ value: s, label: s === "pending_payment" ? "Awaiting payment" : s[0]!.toUpperCase() + s.slice(1) }))]} />
      {items.length === 0 ? (
        <EmptyState icon={CalendarCheck} title="No bookings here" />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Booking</TH>
              <TH>Customer</TH>
              <TH>Provider</TH>
              <TH>Dates</TH>
              <TH className="text-right">Total</TH>
              <TH className="text-right">Commission</TH>
              <TH>Status</TH>
            </tr>
          </THead>
          <TBody>
            {items.map((b) => (
              <TR key={b._id.toString()}>
                <TD>
                  <Link href={`/admin/bookings/${b._id}`} className="font-medium text-primary hover:underline">
                    {b.reference}
                  </Link>
                  <p className="text-xs text-muted-foreground">{(b.listing as unknown as { title: string } | null)?.title}</p>
                </TD>
                <TD className="text-sm">{(b.customer as unknown as { name: string } | null)?.name}</TD>
                <TD className="text-sm">{(b.provider as unknown as { displayName: string } | null)?.displayName}</TD>
                <TD className="text-sm">
                  {formatDate(b.startDate)} – {formatDate(b.endDate)}
                </TD>
                <TD className="text-right tabular-nums">{formatNaira(b.pricing.totalKobo)}</TD>
                <TD className="text-right tabular-nums">
                  {formatNaira(b.pricing.commissionKobo)} <span className="text-xs text-muted-foreground">({formatPercentBps(b.pricing.commissionBps)})</span>
                </TD>
                <TD>
                  <StatusBadge status={b.status} />
                  <span className="block text-xs text-muted-foreground">{b.paymentState.replace("_", " ")}</span>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination basePath="/admin/bookings" page={page} pageSize={pageSize} total={total} params={{ status, q: reference }} />
    </>
  );
}
