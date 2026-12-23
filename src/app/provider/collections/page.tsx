import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { KeyRound } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { FilterTabs, Pagination } from "@/components/shared/filter-tabs";
import { oneOf, pageParam } from "@/lib/search-params";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { COLLECTION_STATUSES } from "@/modules/collection/constants";
import { listProviderCollections } from "@/modules/collection/service";
import { getProviderProfileForUser } from "@/modules/provider/service";

export const metadata: Metadata = { title: "Collections" };

export default async function ProviderCollectionsPage({ searchParams }: PageProps<"/provider/collections">) {
  const user = await requirePageUser(["provider"], "/provider/collections");
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");
  const q = await searchParams;
  const status = oneOf(q.status, COLLECTION_STATUSES);
  const page = pageParam(q.page);
  const { items, total, pageSize, openCount } = await listProviderCollections(profile._id.toString(), { status }, page);
  return (
    <>
      <PageHeader title="Collections" description="Customers asking for their belongings back. Release items only against the customer's one-time code or QR code." />
      <FilterTabs
        basePath="/provider/collections"
        current={status}
        options={[{ label: "All" }, { value: "requested", label: "To approve", count: openCount }, { value: "approved", label: "Approved" }, { value: "completed", label: "Released" }, { value: "rejected", label: "Rejected" }, { value: "cancelled", label: "Cancelled" }]}
      />
      {items.length === 0 ? (
        <EmptyState icon={KeyRound} title="No collections" description="When a customer requests their items back, the request appears here." />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Collection</TH>
              <TH>Customer</TH>
              <TH>Items</TH>
              <TH>When</TH>
              <TH>Status</TH>
            </tr>
          </THead>
          <TBody>
            {items.map((c) => (
              <TR key={c._id.toString()}>
                <TD>
                  <Link href={`/provider/collections/${c._id}`} className="font-mono text-sm font-medium text-primary hover:underline">
                    {c.reference}
                  </Link>
                  <p className="text-xs text-muted-foreground">{(c.booking as { reference?: string } | null)?.reference}</p>
                </TD>
                <TD className="text-sm">
                  {(c.customer as { name?: string } | null)?.name}
                  {c.collectorName && <p className="text-xs text-muted-foreground">Collector: {c.collectorName}</p>}
                </TD>
                <TD className="text-sm">{c.items.length}</TD>
                <TD className="text-sm">{c.scheduledFor || c.preferredAt ? formatDate(c.scheduledFor ?? c.preferredAt, true) : "Opening hours"}</TD>
                <TD>
                  <StatusBadge status={c.status} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <Pagination basePath="/provider/collections" page={page} pageSize={pageSize} total={total} params={{ status }} />
    </>
  );
}
