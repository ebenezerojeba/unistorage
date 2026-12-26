import type { Metadata } from "next";
import Link from "next/link";
import { SearchX, Sparkles, Star, Truck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Pagination } from "@/components/shared/filter-tabs";
import { SearchFilters } from "@/components/marketplace/search-filters";
import { SortSelect } from "@/components/marketplace/sort-select";
import { FiltersSheet } from "@/components/marketplace/filters-sheet";
import { SearchResults } from "@/components/marketplace/search-results";
import type { MapPoint } from "@/components/marketplace/storage-map";
import { formatNaira } from "@/lib/money";
import { cn, formatDate } from "@/lib/utils";
import { lagosToday, toDateOnly } from "@/modules/booking/dates";
import { liveLocations, parseSearchFilters, searchListings, type SearchResult } from "@/modules/storage/search";
import { CATEGORY_LABELS } from "@/modules/storage/constants";
import { aiStatus } from "@/modules/ai/usage";

export const metadata: Metadata = {
  title: "Find storage",
  description: "Search verified storage spaces near you. Filter by location, category, price, capacity and pickup availability.",
};

/** One-tap filters. Each is a plain link that toggles a URL parameter, so they work without JavaScript. */
const QUICK: { key: string; value: string; label: string; icon?: "truck" | "star" }[] = [
  { key: "pickup", value: "1", label: "Pickup available", icon: "truck" },
  { key: "model", value: "item", label: "Pay per item" },
  { key: "model", value: "space", label: "Rent a space" },
  { key: "space", value: "private", label: "Private space" },
  { key: "rating", value: "4", label: "Rated 4+", icon: "star" },
  { key: "providerType", value: "business", label: "Registered businesses" },
];

function mapPoint(l: SearchResult): MapPoint | null {
  if (!l.approxLngLat) return null;
  const from = l.minMonthlyKobo ?? l.minWeeklyKobo ?? l.minDailyKobo;
  const per = l.minMonthlyKobo != null ? "/mo" : l.minWeeklyKobo != null ? "/wk" : "/day";
  return {
    id: l.id,
    slug: l.slug,
    title: l.title,
    area: `${l.area}, ${l.city}`,
    lng: l.approxLngLat[0],
    lat: l.approxLngLat[1],
    priceLabel: from != null ? `${formatNaira(from)}${per}` : undefined,
    photoUrl: l.photoUrl,
    availableLabel: `${l.availableUnits} free`,
  };
}

export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const raw = await searchParams;
  const filters = parseSearchFilters(raw);
  const today = toDateOnly(lagosToday());
  const [result, locations, ai] = await Promise.all([searchListings(filters), liveLocations(), aiStatus()]);
  const params = Object.fromEntries(Object.entries(raw).filter(([k, v]) => k !== "page" && typeof v === "string" && v !== "")) as Record<string, string>;
  const fromLabel = filters.from !== today ? `from ${formatDate(filters.from)}` : undefined;
  const filterKeys = Object.keys(params).filter((k) => k !== "sort");
  const filtered = filterKeys.length > 0;
  const points = result.items.map(mapPoint).filter((p): p is MapPoint => p !== null);

  const toggleHref = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (next.get(key) === value) next.delete(key);
    else next.set(key, value);
    const qs = next.toString();
    return qs ? `/search?${qs}` : "/search";
  };

  const heading = filters.location ? `Storage near ${filters.location}` : filters.category ? `${CATEGORY_LABELS[filters.category]} storage` : "Find storage";

  return (
    <div className="container-page pb-24 pt-6 lg:pt-10">
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="eyebrow">Verified providers only</p>
          <h1 className="mt-2 text-[clamp(1.9rem,3.4vw,2.7rem)] font-bold leading-[1.08]">{heading}</h1>
          <p className="mt-2 text-muted-foreground" aria-live="polite">
            {result.total === 0
              ? "No matching storage right now."
              : `${result.total} ${result.total === 1 ? "space" : "spaces"} with room available${fromLabel ? ` ${fromLabel}` : " today"}.`}
          </p>
        </div>
        <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
          <FiltersSheet activeCount={filterKeys.length}>
            <SearchFilters filters={filters} today={today} locations={locations} idPrefix="fs" />
          </FiltersSheet>
          <SortSelect value={filters.sort} />
        </div>
      </header>

      {/* Quick filters */}
      <nav aria-label="Quick filters" className="-mx-5 mt-6 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:px-0">
        <ul className="flex w-max gap-2 pb-1">
          {QUICK.map((q) => {
            const on = params[q.key] === q.value;
            return (
              <li key={`${q.key}-${q.value}`}>
                <Link
                  href={toggleHref(q.key, q.value)}
                  aria-pressed={on}
                  scroll={false}
                  className={cn(
                    "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-[background-color,border-color,color] duration-200",
                    on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:border-foreground/30",
                  )}
                >
                  {q.icon === "truck" && <Truck className="size-3.5" aria-hidden />}
                  {q.icon === "star" && <Star className={cn("size-3.5", on ? "fill-white" : "fill-brass text-brass")} aria-hidden />}
                  {q.label}
                  {on && <X className="size-3.5" aria-hidden />}
                </Link>
              </li>
            );
          })}
          {filtered && (
            <li>
              <Link href="/search" className="inline-flex h-9 items-center px-2 text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                Clear all
              </Link>
            </li>
          )}
        </ul>
      </nav>

      {ai.available && (
        <p className="mt-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Sparkles className="size-4 text-brass" aria-hidden /> Not sure what you need?
          <Link href="/assistant" className="font-semibold text-primary underline-offset-4 hover:underline">
            Describe it to the storage assistant
          </Link>
        </p>
      )}

      <section aria-labelledby="results-heading" className="mt-6">
        <h2 id="results-heading" className="sr-only">
          Results
        </h2>
        {result.truncated && (
          <Alert tone="info" className="mb-5">
            Showing the best matches. Add a location or other filters to narrow your search.
          </Alert>
        )}
        {result.items.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title={filtered ? "No storage matches these filters" : "No storage is available yet"}
            description={filtered ? "Try a nearby area, a different pricing period, or fewer units." : "Providers are being verified. Please check back soon."}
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
            <SearchResults items={result.items} points={points} highlight={filters.duration} fromLabel={fromLabel} resultsKey={new URLSearchParams(params).toString()} />
            <Pagination basePath="/search" page={result.page} pageSize={result.pageSize} total={result.total} params={params} />
          </>
        )}
      </section>
    </div>
  );
}
