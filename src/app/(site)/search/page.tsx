import type { Metadata } from "next";
import Link from "next/link";
import { SearchX, SlidersHorizontal, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Pagination } from "@/components/shared/filter-tabs";
import { ListingCard } from "@/components/marketplace/listing-card";
import { SearchFilters } from "@/components/marketplace/search-filters";
import { SortSelect } from "@/components/marketplace/sort-select";
import { formatDate } from "@/lib/utils";
import { lagosToday, toDateOnly } from "@/modules/booking/dates";
import { liveLocations, parseSearchFilters, searchListings } from "@/modules/storage/search";
import { aiStatus } from "@/modules/ai/usage";

export const metadata: Metadata = {
  title: "Find storage",
  description: "Search verified storage spaces near you. Filter by location, category, price, capacity and pickup availability.",
};

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const raw = await searchParams;
  const filters = parseSearchFilters(raw);
  const today = toDateOnly(lagosToday());
  const [result, locations, ai] = await Promise.all([searchListings(filters), liveLocations(), aiStatus()]);
  const params = Object.fromEntries(Object.entries(raw).filter(([k, v]) => k !== "page" && typeof v === "string" && v !== "")) as Record<string, string>;
  const fromLabel = filters.from !== today ? `from ${formatDate(filters.from)}` : undefined;
  const filtered = Object.keys(params).some((k) => k !== "sort");

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
        {filters.location ? `Storage near ${filters.location}` : "Find storage"}
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">Every listing here is from a verified provider and has space available.</p>
      {ai.available && (
        <p className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
          <Sparkles className="size-4 text-primary" aria-hidden /> Not sure what you need?
          <Link href="/assistant" className="font-medium text-primary hover:underline">
            Describe it to the storage assistant
          </Link>
        </p>
      )}

      <div className="mt-6 grid gap-8 lg:grid-cols-[280px_1fr]">
        <aside>
          {/* Collapsible on small screens, always open on large ones. */}
          <details className="group rounded-xl border bg-card lg:hidden">
            <summary className="flex cursor-pointer list-none items-center gap-2 p-4 text-sm font-medium">
              <SlidersHorizontal className="size-4" aria-hidden /> Filters
            </summary>
            <div className="border-t p-4">
              <SearchFilters filters={filters} today={today} locations={locations} idPrefix="fm" />
            </div>
          </details>
          <div className="hidden rounded-xl border bg-card p-5 lg:block">
            <SearchFilters filters={filters} today={today} locations={locations} idPrefix="fd" />
          </div>
        </aside>

        <section aria-labelledby="results-heading">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 id="results-heading" className="text-sm text-muted-foreground" aria-live="polite">
              {result.total === 0 ? "No matching storage" : `${result.total} storage ${result.total === 1 ? "space" : "spaces"} available`}
              {fromLabel ? ` ${fromLabel}` : ""}
            </h2>
            <SortSelect value={filters.sort} />
          </div>
          {result.truncated && (
            <Alert tone="info" className="mb-4">
              Showing the best matches. Add a location or other filters to narrow your search.
            </Alert>
          )}
          {result.items.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title={filtered ? "No storage matches these filters" : "No storage is available yet"}
              description={
                filtered
                  ? "Try a nearby area, a different pricing period, or fewer units."
                  : "Providers are being verified. Please check back soon."
              }
              action={
                filtered ? (
                  <Button asChild variant="outline">
                    <Link href="/search">Clear all filters</Link>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {result.items.map((l) => (
                  <ListingCard key={l.id} listing={l} highlight={filters.duration} fromLabel={fromLabel} />
                ))}
              </div>
              <Pagination basePath="/search" page={result.page} pageSize={result.pageSize} total={result.total} params={params} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}
