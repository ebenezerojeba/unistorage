import type { Metadata } from "next";
import Link from "next/link";
import { Warehouse } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { FilterTabs, Pagination } from "@/components/shared/filter-tabs";
import { requirePageUser } from "@/modules/auth/session";
import { listListingsForAdmin } from "@/modules/storage/service";
import { LISTING_STATUSES } from "@/modules/storage/constants";
import { StorageListing } from "@/modules/storage/model";
import { oneOf, pageParam } from "@/lib/search-params";
import { formatDate, humanize } from "@/lib/utils";

export const metadata: Metadata = { title: "Listings" };

export default async function AdminListingsPage({ searchParams }: PageProps<"/admin/listings">) {
  await requirePageUser(["admin"]);
  const q = await searchParams;
  const status = oneOf(q.status, LISTING_STATUSES);
  const page = pageParam(q.page);
  const [{ items, total, pageSize }, pending] = await Promise.all([listListingsForAdmin({ status }, page), StorageListing.countDocuments({ status: "pending_review" })]);
  return (
    <>
      <PageHeader title="Listings" description="Only approved listings from verified providers appear in search." />
      <FilterTabs
        basePath="/admin/listings"
        current={status}
        options={[{ label: "All" }, { value: "pending_review", label: "Pending review", count: pending }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }, { value: "suspended", label: "Suspended" }, { value: "draft", label: "Drafts" }]}
      />
      {items.length === 0 ? (
        <EmptyState icon={Warehouse} title="No listings here" />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Listing</TH>
              <TH>Provider</TH>
              <TH>Model</TH>
              <TH>Submitted</TH>
              <TH>Status</TH>
            </tr>
          </THead>
          <TBody>
            {items.map((l) => {
              const prov = l.provider as unknown as { displayName: string; status: string } | null;
              const loc = l.location as unknown as { area: string; city: string } | null;
              return (
                <TR key={l._id.toString()}>
                  <TD>
                    <Link href={`/admin/listings/${l._id}`} className="font-medium text-primary hover:underline">
                      {l.title}
                    </Link>
                    <p className="text-xs text-muted-foreground">{loc ? `${loc.area}, ${loc.city}` : ""}</p>
                  </TD>
                  <TD>
                    {prov?.displayName} {prov && prov.status !== "approved" && <StatusBadge status={prov.status} className="ml-1" />}
                  </TD>
                  <TD>{humanize(l.pricingModel)}</TD>
                  <TD>{formatDate(l.submittedAt)}</TD>
                  <TD>
                    <StatusBadge status={l.status} />
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      <Pagination basePath="/admin/listings" page={page} pageSize={pageSize} total={total} params={{ status }} />
    </>
  );
}
