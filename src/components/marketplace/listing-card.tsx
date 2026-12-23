import Image from "next/image";
import Link from "next/link";
import { BadgeCheck, MapPin, Star, Truck, Warehouse } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatNaira } from "@/lib/money";
import type { SearchResult } from "@/modules/storage/search";
import type { DurationUnit } from "@/modules/storage/constants";

const PRICE_KEYS: [DurationUnit, "minDailyKobo" | "minWeeklyKobo" | "minMonthlyKobo", string][] = [
  ["daily", "minDailyKobo", "day"],
  ["weekly", "minWeeklyKobo", "week"],
  ["monthly", "minMonthlyKobo", "month"],
];

export function storageTypeLabel(model: "item" | "space", spaceType?: "shared" | "private") {
  if (model === "item") return "Item-based";
  return spaceType ? `${spaceType === "private" ? "Private" : "Shared"} space` : "Space-based";
}

/** "From" prices for every duration a listing offers, so customers can compare. */
export function PriceList({ listing, highlight }: { listing: Pick<SearchResult, "minDailyKobo" | "minWeeklyKobo" | "minMonthlyKobo">; highlight?: DurationUnit }) {
  const prices = PRICE_KEYS.filter(([, key]) => listing[key] != null);
  if (prices.length === 0) return null;
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {prices.map(([unit, key, label]) => (
        <div key={unit} className={highlight && highlight !== unit ? "text-muted-foreground" : undefined}>
          <dt className="sr-only">From, per {label}</dt>
          <dd>
            <span className="font-semibold text-foreground">{formatNaira(listing[key]!)}</span>
            <span className="text-muted-foreground">/{label}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ListingCard({ listing, highlight, fromLabel }: { listing: SearchResult; highlight?: DurationUnit; fromLabel?: string }) {
  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border bg-card shadow-xs transition-shadow hover:shadow-md">
      <Link href={`/storage/${listing.slug}`} className="flex flex-1 flex-col focus-visible:outline-offset-[-2px]">
        <div className="relative aspect-[4/3] bg-muted">
          {listing.photoUrl ? (
            <Image src={listing.photoUrl} alt="" fill sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" className="object-cover" />
          ) : (
            <div className="flex h-full items-center justify-center text-muted-foreground">
              <Warehouse className="size-10" aria-hidden />
            </div>
          )}
          <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
            <Badge tone="brand" className="bg-white/95">{storageTypeLabel(listing.pricingModel, listing.spaceType)}</Badge>
            {listing.pickupAvailable && (
              <Badge tone="info" className="bg-white/95">
                <Truck className="size-3" aria-hidden /> Pickup
              </Badge>
            )}
          </div>
        </div>
        <div className="flex flex-1 flex-col gap-2 p-4">
          <h3 className="line-clamp-2 font-semibold leading-snug group-hover:text-primary">{listing.title}</h3>
          <p className="flex items-center gap-1 text-sm text-muted-foreground">
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">
              {listing.area}, {listing.city}
              {listing.nearbyUniversity ? ` · near ${listing.nearbyUniversity}` : ""}
            </span>
          </p>
          <p className="flex items-center gap-1.5 text-sm">
            <span className="truncate">{listing.providerName}</span>
            <BadgeCheck className="size-4 shrink-0 text-primary" aria-label="Verified provider" />
            {listing.ratingCount > 0 && (
              <span className="ml-auto flex items-center gap-0.5 text-muted-foreground">
                <Star className="size-3.5 fill-accent text-accent" aria-hidden />
                {listing.ratingAverage.toFixed(1)} <span className="sr-only">out of 5 from</span>({listing.ratingCount})
              </span>
            )}
          </p>
          <div className="mt-auto space-y-1 border-t pt-3">
            <PriceList listing={listing} highlight={highlight} />
            <p className="text-xs text-muted-foreground">
              {listing.availableUnits} of {listing.totalUnits} {listing.pricingModel === "space" ? "spaces" : "units"} free{fromLabel ? ` ${fromLabel}` : " today"}
            </p>
          </div>
        </div>
      </Link>
    </article>
  );
}
