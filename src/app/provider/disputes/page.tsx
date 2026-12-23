import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { DisputeTable } from "@/components/dispute/dispute-view";
import { Pagination } from "@/components/shared/filter-tabs";
import { pageParam } from "@/lib/search-params";
import { requirePageUser } from "@/modules/auth/session";
import { listDisputes } from "@/modules/dispute/service";
import { getProviderProfileForUser } from "@/modules/provider/service";

export const metadata: Metadata = { title: "Problems reported" };

export default async function ProviderDisputesPage({ searchParams }: PageProps<"/provider/disputes">) {
  const user = await requirePageUser(["provider"], "/provider/disputes");
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");
  const page = pageParam((await searchParams).page);
  const { items, total, pageSize } = await listDisputes({ provider: profile._id.toString() }, page);
  return (
    <>
      <PageHeader title="Problems reported" description="Reports about your bookings, from customers or from you. Payouts for a booking wait until its reports are closed." />
      <DisputeTable items={items} base="/provider/disputes" />
      <Pagination basePath="/provider/disputes" page={page} pageSize={pageSize} total={total} />
    </>
  );
}
