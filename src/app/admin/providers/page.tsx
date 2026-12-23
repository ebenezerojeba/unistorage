import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { FilterTabs, Pagination } from "@/components/shared/filter-tabs";
import { requirePageUser } from "@/modules/auth/session";
import { listProvidersForAdmin } from "@/modules/provider/service";
import { PROVIDER_STATUSES } from "@/modules/provider/constants";
import { ProviderProfile } from "@/modules/provider/model";
import { oneOf, pageParam } from "@/lib/search-params";
import { formatDate, humanize } from "@/lib/utils";

export const metadata: Metadata = { title: "Providers" };

export default async function AdminProvidersPage({ searchParams }: PageProps<"/admin/providers">) {
  await requirePageUser(["admin"]);
  const q = await searchParams;
  const status = oneOf(q.status, PROVIDER_STATUSES);
  const page = pageParam(q.page);
  const [{ items, total, pageSize }, pendingCount] = await Promise.all([listProvidersForAdmin({ status }, page), ProviderProfile.countDocuments({ status: "pending" })]);
  return (
    <>
      <PageHeader title="Providers" description="Review applications and manage provider accounts." />
      <FilterTabs
        basePath="/admin/providers"
        current={status}
        options={[{ label: "All" }, { value: "pending", label: "Pending review", count: pendingCount }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }, { value: "suspended", label: "Suspended" }, { value: "draft", label: "Incomplete" }]}
      />
      {items.length === 0 ? (
        <EmptyState icon={ShieldCheck} title="No providers here" description={status === "pending" ? "No applications are waiting for review." : undefined} />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Provider</TH>
              <TH>Type</TH>
              <TH>Contact</TH>
              <TH>Submitted</TH>
              <TH>Status</TH>
            </tr>
          </THead>
          <TBody>
            {items.map((p) => {
              const u = p.user as unknown as { name: string; email: string } | null;
              return (
                <TR key={p._id.toString()}>
                  <TD>
                    <Link href={`/admin/providers/${p._id}`} className="font-medium text-primary hover:underline">
                      {p.displayName}
                    </Link>
                    <p className="text-xs text-muted-foreground">{p.city}</p>
                  </TD>
                  <TD>{humanize(p.providerType)}</TD>
                  <TD>
                    <p>{u?.name}</p>
                    <p className="text-xs text-muted-foreground">{u?.email}</p>
                  </TD>
                  <TD>{formatDate(p.submittedAt)}</TD>
                  <TD>
                    <StatusBadge status={p.status} />
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      <Pagination basePath="/admin/providers" page={page} pageSize={pageSize} total={total} params={{ status }} />
    </>
  );
}
