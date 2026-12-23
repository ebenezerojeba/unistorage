import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Boxes, Search } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { FilterTabs, Pagination } from "@/components/shared/filter-tabs";
import { InventoryList } from "@/components/inventory/inventory-list";
import { oneOf, pageParam, sp } from "@/lib/search-params";
import { requirePageUser } from "@/modules/auth/session";
import { INVENTORY_STATUSES } from "@/modules/inventory/constants";
import { listProviderInventory } from "@/modules/inventory/service";
import { getProviderProfileForUser } from "@/modules/provider/service";

export const metadata: Metadata = { title: "Inventory" };

export default async function ProviderInventoryPage({ searchParams }: PageProps<"/provider/inventory">) {
  const user = await requirePageUser(["provider"], "/provider/inventory");
  const profile = await getProviderProfileForUser(user.id);
  if (!profile) redirect("/provider/onboarding");
  const q = await searchParams;
  const status = oneOf(q.status, INVENTORY_STATUSES);
  const term = sp(q.q)?.slice(0, 40);
  const page = pageParam(q.page);
  const { items, total, pageSize } = await listProviderInventory(profile._id.toString(), { status, q: term }, page);
  return (
    <>
      <PageHeader title="Inventory" description="Every customer item in your care. Check items in and update them from the booking." />
      <form className="mb-4 flex max-w-md gap-2" role="search">
        {status && <input type="hidden" name="status" value={status} />}
        <Input name="q" defaultValue={term} placeholder="Inventory or booking reference, e.g. INV-7KQ2M9XA" aria-label="Search by reference" />
        <Button type="submit" variant="outline">
          <Search aria-hidden /> Find
        </Button>
      </form>
      <FilterTabs
        basePath="/provider/inventory"
        current={status}
        options={[{ label: "All" }, { value: "received", label: "Received" }, { value: "in_storage", label: "In storage" }, { value: "collection_requested", label: "Collection requested" }, { value: "damaged", label: "Damaged" }, { value: "missing", label: "Missing" }, { value: "released", label: "Released" }]}
      />
      {items.length === 0 ? (
        <EmptyState icon={Boxes} title={term ? "No item with that reference" : "No items yet"} description="Items appear here when you check them in on a booking." />
      ) : (
        <InventoryList
          items={items}
          showSlot
          actions={(r) => (
            <Link href={`/provider/bookings/${r.booking}`} className="text-xs text-primary hover:underline">
              {r.bookingReference}
              {(r.customer as { name?: string } | undefined)?.name ? ` · ${(r.customer as { name: string }).name}` : ""}
            </Link>
          )}
        />
      )}
      <Pagination basePath="/provider/inventory" page={page} pageSize={pageSize} total={total} params={{ status, q: term }} />
    </>
  );
}
