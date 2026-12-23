import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { DisputeTable } from "@/components/dispute/dispute-view";
import { FilterTabs, Pagination } from "@/components/shared/filter-tabs";
import { oneOf, pageParam } from "@/lib/search-params";
import { requirePageUser } from "@/modules/auth/session";
import { DISPUTE_STATUSES } from "@/modules/dispute/constants";
import { disputeCounts, listDisputes } from "@/modules/dispute/service";

export const metadata: Metadata = { title: "Disputes" };

export default async function AdminDisputesPage({ searchParams }: PageProps<"/admin/disputes">) {
  await requirePageUser(["admin"]);
  const q = await searchParams;
  const status = oneOf(q.status, DISPUTE_STATUSES) ?? (q.status === "all" ? undefined : "open");
  const page = pageParam(q.page);
  const [{ items, total, pageSize }, counts] = await Promise.all([listDisputes({ status }, page), disputeCounts()]);
  return (
    <>
      <PageHeader title="Disputes" description="Problems reported by customers and providers. While a report is open, that booking's payments are held out of settlements." />
      <FilterTabs
        basePath="/admin/disputes"
        current={status ?? "all"}
        options={[
          { value: "open", label: "Open", count: counts.open ?? 0 },
          { value: "investigating", label: "Investigating", count: counts.investigating ?? 0 },
          { value: "resolved", label: "Resolved" },
          { value: "rejected", label: "Closed without action" },
          { value: "all", label: "All" },
        ]}
      />
      <DisputeTable items={items} base="/admin/disputes" />
      <Pagination basePath="/admin/disputes" page={page} pageSize={pageSize} total={total} params={{ status: status ?? "all" }} />
    </>
  );
}
