import Image from "next/image";
import Link from "next/link";
import { BadgeCheck, Box, MapPin, Star, Truck, Warehouse } from "lucide-react";
import { formatNaira } from "@/lib/money";
import { cn } from "@/lib/utils";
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
    <dl className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1 text-sm">
      <dt className="text-xs font-medium text-muted-foreground">From</dt>
      {prices.map(([unit, key, label]) => (
        <div key={unit} className={cn("tnum", highlight && highlight !== unit && "opacity-55")}>
          <dt className="sr-only">From, per {label}</dt>
          <dd>
            <span className="font-display text-[1.02rem] font-bold tracking-tight text-foreground">{formatNaira(listing[key]!)}</span>
            <span className="text-muted-foreground">/{label}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Shown when a provider hasn't uploaded photos yet: branded and honest, never a stock image. */
export function ListingPlaceholder({ model, area, className }: { model: "item" | "space"; area?: string; className?: string }) {
  const Icon = model === "item" ? Box : Warehouse;
  return (
    <div className={cn("relative flex h-full w-full flex-col items-center justify-center gap-2 overflow-hidden bg-[#ece5d7] text-[#6f6656]", className)}>
      <div
        aria-hidden
        className="absolute inset-0 opacity-60"
        style={{ backgroundImage: "linear-gradient(#ddd3c0 1px, transparent 1px), linear-gradient(90deg, #ddd3c0 1px, transparent 1px)", backgroundSize: "28px 28px", maskImage: "radial-gradient(circle at center, black 20%, transparent 75%)" }}
      />
      <span className="relative grid size-14 place-items-center rounded-2xl bg-[#f7f2e8] shadow-soft">
        <Icon className="size-6 text-primary" aria-hidden />
      </span>
      {area && <span className="relative text-xs font-medium tracking-wide">Photos coming soon · {area}</span>}
    </div>
  );
}

export function ListingCard({ listing, highlight, fromLabel }: { listing: SearchResult; highlight?: DurationUnit; fromLabel?: string }) {
  const unitWord = listing.pricingModel === "space" ? "spaces" : "units";
  const freeShare = listing.totalUnits > 0 ? Math.max(0.04, Math.min(1, listing.availableUnits / listing.totalUnits)) : 0;
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-3xl border border-border/80 bg-card shadow-soft transition-[box-shadow,transform] duration-500 ease-(--ease-out-quint) hover:-translate-y-1 hover:shadow-lift">
      <Link href={`/storage/${listing.slug}`} className="flex flex-1 flex-col rounded-3xl focus-visible:outline-offset-[-3px]">
        <div className="relative m-2 mb-0 aspect-[4/3] overflow-hidden rounded-[1.15rem] bg-muted">
          {listing.photoUrl ? (
            <Image
              src={listing.photoUrl}
              alt=""
              fill
              sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
              className="object-cover transition-transform duration-700 ease-(--ease-out-quint) group-hover:scale-[1.04]"
            />
          ) : (
            <ListingPlaceholder model={listing.pricingModel} area={listing.area} />
          )}
          <div className="absolute inset-x-3 top-3 flex flex-wrap gap-1.5">
            <span className="rounded-full bg-white/92 px-2.5 py-1 text-[0.7rem] font-semibold text-foreground shadow-sm backdrop-blur">
              {storageTypeLabel(listing.pricingModel, listing.spaceType)}
            </span>
            {listing.pickupAvailable && (
              <span className="inline-flex items-center gap-1 rounded-full bg-forest/85 px-2.5 py-1 text-[0.7rem] font-semibold text-white shadow-sm backdrop-blur">
                <Truck className="size-3" aria-hidden /> Pickup
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-1 flex-col gap-2.5 p-5 pt-4">
          <div className="flex items-start justify-between gap-3">
            <h3 className="line-clamp-2 font-display text-[1.06rem] font-semibold leading-snug tracking-tight">{listing.title}</h3>
            {listing.ratingCount > 0 && (
              <span className="tnum mt-0.5 flex shrink-0 items-center gap-1 text-sm font-medium">
                <Star className="size-3.5 fill-brass text-brass" aria-hidden />
                {listing.ratingAverage.toFixed(1)}
                <span className="sr-only">out of 5 from</span>
                <span className="text-muted-foreground">({listing.ratingCount})</span>
              </span>
            )}
          </div>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <MapPin className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">
              {listing.area}, {listing.city}
              {listing.nearbyUniversity ? ` · near ${listing.nearbyUniversity}` : ""}
            </span>
          </p>
          <p className="flex items-center gap-1.5 text-sm">
            <span className="truncate font-medium">{listing.providerName}</span>
            <BadgeCheck className="size-4 shrink-0 text-emerald" aria-label="Verified provider" />
          </p>
          <div className="mt-auto space-y-3 border-t border-dashed pt-3.5">
            <PriceList listing={listing} highlight={highlight} />
            <div>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span className="tnum">
                  <span className="font-semibold text-foreground">{listing.availableUnits}</span> of {listing.totalUnits} {unitWord} free{fromLabel ? ` ${fromLabel}` : " today"}
                </span>
              </div>
              <div aria-hidden className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
                <div className="h-full origin-left rounded-full bg-emerald transition-transform duration-700" style={{ width: `${freeShare * 100}%` }} />
              </div>
            </div>
          </div>
        </div>
      </Link>
    </article>
  );
}
