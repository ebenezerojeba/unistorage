import type { Metadata } from "next";
import Link from "next/link";
import { Package } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { EmptyState } from "@/components/ui/feedback";
import { FilterTabs, Pagination } from "@/components/shared/filter-tabs";
import { InventoryList } from "@/components/inventory/inventory-list";
import { oneOf, pageParam } from "@/lib/search-params";
import { requirePageUser } from "@/modules/auth/session";
import { INVENTORY_STATUSES } from "@/modules/inventory/constants";
import { listCustomerInventory } from "@/modules/inventory/service";

export const metadata: Metadata = { title: "My belongings" };

export default async function CustomerInventoryPage({ searchParams }: PageProps<"/customer/inventory">) {
  const user = await requirePageUser(["customer"], "/customer/inventory");
  const q = await searchParams;
  const status = oneOf(q.status, INVENTORY_STATUSES);
  const page = pageParam(q.page);
  const { items, total, pageSize } = await listCustomerInventory(user.id, { status }, page);
  return (
    <>
      <PageHeader title="My belongings" description="Everything you have in storage, with its condition on arrival and photos. To collect, open the booking." />
      <FilterTabs
        basePath="/customer/inventory"
        current={status}
        options={[{ label: "All" }, { value: "in_storage", label: "In storage" }, { value: "collection_requested", label: "Collection requested" }, { value: "expected", label: "Expected" }, { value: "released", label: "Collected" }, { value: "damaged", label: "Damaged" }, { value: "missing", label: "Missing" }]}
      />
      {items.length === 0 ? (
        <EmptyState icon={Package} title={status ? "Nothing here" : "Nothing in storage yet"} description="When a provider checks your items in, they appear here." action={<Link href="/customer/bookings" className="text-sm text-primary underline">Your bookings</Link>} />
      ) : (
        <InventoryList
          items={items}
          actions={(r) => (
            <Link href={`/customer/bookings/${r.booking}`} className="text-xs text-primary hover:underline">
              {r.bookingReference}
              {(r.location as { name?: string } | undefined)?.name ? ` · ${(r.location as { name: string }).name}` : ""}
            </Link>
          )}
        />
      )}
      <Pagination basePath="/customer/inventory" page={page} pageSize={pageSize} total={total} params={{ status }} />
    </>
  );
}
