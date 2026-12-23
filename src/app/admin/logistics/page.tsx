import type { Metadata } from "next";
import Link from "next/link";
import { Search, Truck } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { FilterTabs, Pagination } from "@/components/shared/filter-tabs";
import { formatNaira } from "@/lib/money";
import { oneOf, pageParam, sp } from "@/lib/search-params";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { LOGISTICS_STATUSES, LOGISTICS_TYPES, LOGISTICS_TYPE_LABELS } from "@/modules/logistics/constants";
import { listLogisticsForAdmin } from "@/modules/logistics/service";

export const metadata: Metadata = { title: "Logistics" };

export default async function AdminLogisticsPage({ searchParams }: PageProps<"/admin/logistics">) {
  await requirePageUser(["admin"], "/admin/logistics");
  const q = await searchParams;
  const status = oneOf(q.status, LOGISTICS_STATUSES);
  const type = oneOf(q.type, LOGISTICS_TYPES);
  const term = sp(q.q)?.slice(0, 30);
  const page = pageParam(q.page);
  const { items, total, pageSize, counts } = await listLogisticsForAdmin({ status, type, q: term }, page);
  return (
    <>
      <PageHeader
        title="Logistics"
        description="Pickups to storage and return deliveries. Transport fees are kept apart from storage and aren't commissioned."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/admin/logistics/partners">Partners</Link>
          </Button>
        }
      />
      <form className="mb-4 flex max-w-md gap-2" role="search">
        {status && <input type="hidden" name="status" value={status} />}
        <Input name="q" defaultValue={term} placeholder="Reference, e.g. LG-7KQ2M9XA" aria-label="Search by reference" />
        <Button type="submit" variant="outline">
          <Search aria-hidden /> Find
        </Button>
      </form>
      <FilterTabs
        basePath="/admin/logistics"
        current={status}
        options={[
          { label: "All" },
          { value: "requested", label: "To assign", count: counts.requested },
          { value: "assigned", label: "Assigned", count: counts.assigned },
          { value: "in_transit", label: "In transit", count: counts.in_transit },
          { value: "delivered", label: "Delivered", count: counts.delivered },
          { value: "completed", label: "Completed" },
          { value: "cancelled", label: "Cancelled" },
        ]}
      />
      <p className="mb-3 flex gap-3 text-sm">
        {[undefined, ...LOGISTICS_TYPES].map((t) => (
          <Link key={t ?? "all"} href={{ pathname: "/admin/logistics", query: { ...(status ? { status } : {}), ...(t ? { type: t } : {}) } }} className={t === type ? "font-medium text-foreground underline" : "text-muted-foreground hover:underline"}>
            {t ? LOGISTICS_TYPE_LABELS[t] : "All types"}
          </Link>
        ))}
      </p>
      {items.length === 0 ? (
        <EmptyState icon={Truck} title="Nothing here" description="Paid pickups and approved return deliveries appear here." />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Job</TH>
              <TH>Customer</TH>
              <TH>Area</TH>
              <TH>When</TH>
              <TH>Partner</TH>
              <TH className="text-right">Fee</TH>
              <TH>Status</TH>
            </tr>
          </THead>
          <TBody>
            {items.map((j) => (
              <TR key={j._id.toString()}>
                <TD>
                  <Link href={`/admin/logistics/${j._id}`} className="font-mono text-sm font-medium text-primary hover:underline">
                    {j.reference}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {LOGISTICS_TYPE_LABELS[j.type as keyof typeof LOGISTICS_TYPE_LABELS]} · {(j.booking as { reference?: string } | null)?.reference}
                  </p>
                </TD>
                <TD className="text-sm">{(j.customer as { name?: string } | null)?.name}</TD>
                <TD className="text-sm">
                  {j.address?.area}, {j.address?.city}
                </TD>
                <TD className="text-sm">{j.scheduledFor ? formatDate(j.scheduledFor, true) : `${formatDate(j.preferredDate)} (preferred)`}</TD>
                <TD className="text-sm">{(j.partner as { name?: string } | null)?.name ?? "—"}</TD>
                <TD className="text-right tabular-nums">{formatNaira(j.feeKobo)}</TD>
                <TD>
                  <StatusBadge status={j.status} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination basePath="/admin/logistics" page={page} pageSize={pageSize} total={total} params={{ status, type, q: term }} />
    </>
  );
}
