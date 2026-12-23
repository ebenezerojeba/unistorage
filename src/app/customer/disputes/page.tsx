import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { DisputeTable } from "@/components/dispute/dispute-view";
import { Pagination } from "@/components/shared/filter-tabs";
import { pageParam } from "@/lib/search-params";
import { requirePageUser } from "@/modules/auth/session";
import { listDisputes } from "@/modules/dispute/service";

export const metadata: Metadata = { title: "Problems reported" };

export default async function CustomerDisputesPage({ searchParams }: PageProps<"/customer/disputes">) {
  const user = await requirePageUser(["customer"], "/customer/disputes");
  const page = pageParam((await searchParams).page);
  const { items, total, pageSize } = await listDisputes({ customer: user.id }, page);
  return (
    <>
      <PageHeader title="Problems reported" description="To report something new, open the booking and choose Report a problem." />
      <DisputeTable items={items} base="/customer/disputes" />
      <Pagination basePath="/customer/disputes" page={page} pageSize={pageSize} total={total} />
    </>
  );
}
