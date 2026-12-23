import type { Metadata } from "next";
import Link from "next/link";
import { Star } from "lucide-react";
import { PageHeader } from "@/components/layout/dashboard-shell";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/feedback";
import { ActionButton } from "@/components/shared/action-button";
import { FilterTabs, Pagination } from "@/components/shared/filter-tabs";
import { oneOf, pageParam, sp } from "@/lib/search-params";
import { formatDate } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth/session";
import { listReviewsForAdmin } from "@/modules/review/service";

export const metadata: Metadata = { title: "Reviews" };

export default async function AdminReviewsPage({ searchParams }: PageProps<"/admin/reviews">) {
  await requirePageUser(["admin"]);
  const q = await searchParams;
  const status = oneOf(q.status, ["published", "hidden"] as const);
  const low = sp(q.low) === "1";
  const page = pageParam(q.page);
  const { items, total, pageSize } = await listReviewsForAdmin({ status, maxRating: low ? 2 : undefined }, page);
  return (
    <>
      <PageHeader title="Reviews" description="Customer reviews appear on listings straight away. Hide ones that are abusive, off-topic or contain personal details; ratings update automatically." />
      <div className="flex flex-wrap gap-4">
        <FilterTabs basePath="/admin/reviews" current={status} options={[{ label: "All" }, { value: "published", label: "Published" }, { value: "hidden", label: "Hidden" }]} />
        <FilterTabs basePath="/admin/reviews" param="low" current={low ? "1" : undefined} options={[{ value: "1", label: "1–2 stars" }]} />
      </div>
      {items.length === 0 ? (
        <EmptyState icon={Star} title="No reviews here" />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Review</TH>
              <TH>Listing</TH>
              <TH>By</TH>
              <TH>Status</TH>
              <TH />
            </tr>
          </THead>
          <TBody>
            {items.map((r) => {
              const listing = r.listing as unknown as { title: string; slug: string } | null;
              return (
                <TR key={r._id.toString()}>
                  <TD className="max-w-md text-sm">
                    <p className="font-medium" aria-label={`${r.rating} out of 5`}>
                      {"★".repeat(r.rating)}
                      <span className="text-muted-foreground">{"★".repeat(5 - r.rating)}</span>
                    </p>
                    {r.comment && <p className="mt-1 whitespace-pre-line">{r.comment}</p>}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {(r.booking as unknown as { reference: string } | null)?.reference} · {formatDate(r.createdAt)}
                    </p>
                  </TD>
                  <TD className="text-sm">
                    {listing && (
                      <Link href={`/storage/${listing.slug}`} className="text-primary hover:underline">
                        {listing.title}
                      </Link>
                    )}
                  </TD>
                  <TD className="text-sm">{(r.customer as unknown as { name: string } | null)?.name}</TD>
                  <TD>
                    <StatusBadge status={r.status} />
                  </TD>
                  <TD>
                    {r.status === "published" ? (
                      <ActionButton endpoint={`/api/admin/reviews/${r._id}`} body={{ status: "hidden" }} size="sm" variant="outline" reason={{ label: "Why hide it? (audit log only)", required: true }} confirm={{ title: "Hide this review?" }} successMessage="Review hidden">
                        Hide
                      </ActionButton>
                    ) : (
                      <ActionButton endpoint={`/api/admin/reviews/${r._id}`} body={{ status: "published" }} size="sm" variant="ghost" successMessage="Review published">
                        Publish again
                      </ActionButton>
                    )}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      <Pagination basePath="/admin/reviews" page={page} pageSize={pageSize} total={total} params={{ status, low: low ? "1" : undefined }} />
    </>
  );
}
