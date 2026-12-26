import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BadgeCheck, Clock, Info, MapPin, ShieldCheck, Star, Truck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { BookableCalculator } from "@/components/marketplace/bookable-calculator";
import { getCurrentUser } from "@/modules/auth/session";
import { PhotoGallery } from "@/components/marketplace/photo-gallery";
import { PriceList, storageTypeLabel } from "@/components/marketplace/listing-card";
import { formatNaira } from "@/lib/money";
import { formatDate } from "@/lib/utils";
import { availabilityByPlan } from "@/modules/booking/availability";
import { MAX_ADVANCE_DAYS, MAX_DURATION, addDays, lagosToday, toDateOnly } from "@/modules/booking/dates";
import { listPublicReviews } from "@/modules/review/service";
import { getPublicListing } from "@/modules/storage/service";
import { CATEGORY_LABELS, DAY_NAMES, type StorageCategory } from "@/modules/storage/constants";

export async function generateMetadata({ params }: PageProps<"/storage/[slug]">): Promise<Metadata> {
  const data = await getPublicListing((await params).slug);
  if (!data) return { title: "Storage not found" };
  const { listing, location } = data;
  return {
    title: listing.title,
    description: `${storageTypeLabel(listing.pricingModel, listing.spaceType ?? undefined)} storage in ${location.area}, ${location.city}. ${listing.description.slice(0, 120)}`,
    openGraph: listing.photos[0] ? { images: [listing.photos[0].url] } : undefined,
  };
}

function size(plan: { kind: string; maxDimensionsCm?: { length?: number | null; width?: number | null; height?: number | null } | null; maxWeightKg?: number | null; areaSqm?: number | null; volumeCbm?: number | null; spaceType?: string | null }) {
  if (plan.kind === "space") {
    const parts = [plan.areaSqm ? `${plan.areaSqm} m²` : null, plan.volumeCbm ? `${plan.volumeCbm} m³` : null, plan.spaceType ? (plan.spaceType === "private" ? "Private" : "Shared") : null];
    return parts.filter(Boolean).join(" · ") || "—";
  }
  const d = plan.maxDimensionsCm;
  const dims = d?.length && d.width && d.height ? `Up to ${d.length}×${d.width}×${d.height} cm` : null;
  return [dims, plan.maxWeightKg ? `max ${plan.maxWeightKg} kg` : null].filter(Boolean).join(" · ") || "—";
}

export default async function ListingPage({ params }: PageProps<"/storage/[slug]">) {
  const data = await getPublicListing((await params).slug);
  if (!data) notFound();
  const { listing, provider, location, plans } = data;
  const today = lagosToday();
  const [available, reviews, viewer] = await Promise.all([availabilityByPlan(plans, today, today), listPublicReviews(listing._id.toString()), getCurrentUser()]);
  const hours = [...location.openingHours].sort((a, b) => ((a.day + 6) % 7) - ((b.day + 6) % 7));
  const security = [...new Set([...(location.securityFeatures ?? []), ...(listing.features ?? [])])];

  return (
    <div className="container-page pb-32 pt-6 lg:pb-20 lg:pt-8">
      <nav aria-label="Breadcrumb" className="mb-5 flex items-center gap-1.5 text-sm text-muted-foreground">
        <Link href="/search" className="hover:text-foreground">
          Find storage
        </Link>
        <span aria-hidden className="text-border">/</span>
        <Link href={`/search?location=${encodeURIComponent(location.area)}`} className="hover:text-foreground">
          {location.area}
        </Link>
      </nav>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-12">
        <div className="min-w-0 space-y-10">
          <PhotoGallery photos={listing.photos} title={listing.title} model={listing.pricingModel} area={location.area} />

          <header className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Badge tone="brand">{storageTypeLabel(listing.pricingModel, listing.spaceType ?? undefined)}</Badge>
              {listing.pickupAvailable && (
                <Badge tone="info">
                  <Truck className="size-3" aria-hidden /> Pickup &amp; return delivery
                </Badge>
              )}
              {listing.categories.map((c: StorageCategory) => (
                <Badge key={c}>{CATEGORY_LABELS[c]}</Badge>
              ))}
            </div>
            <h1 className="text-[clamp(1.9rem,3.6vw,2.75rem)] font-bold leading-[1.08]">{listing.title}</h1>
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="flex items-center gap-1">
                <MapPin className="size-4" aria-hidden />
                {location.area}, {location.city}, {location.state}
              </span>
              {listing.ratingCount > 0 && (
                <span className="flex items-center gap-1">
                  <Star className="size-4 fill-brass text-brass" aria-hidden />
                  {listing.ratingAverage.toFixed(1)} ({listing.ratingCount} {listing.ratingCount === 1 ? "review" : "reviews"})
                </span>
              )}
            </p>
            <PriceList listing={listing} />
          </header>

          <section aria-labelledby="about">
            <h2 id="about" className="mb-3 text-xl font-semibold">About this storage</h2>
            <p className="max-w-prose whitespace-pre-line leading-relaxed text-muted-foreground">{listing.description}</p>
          </section>

          <section aria-labelledby="units">
            <h2 id="units" className="mb-4 text-xl font-semibold">Storage units &amp; prices</h2>
            <div>
              <Table>
                <THead>
                  <TR>
                    <TH>Unit</TH>
                    <TH>Size</TH>
                    <TH className="text-right">Daily</TH>
                    <TH className="text-right">Weekly</TH>
                    <TH className="text-right">Monthly</TH>
                    <TH className="text-right">Free today</TH>
                  </TR>
                </THead>
                <TBody>
                  {plans.map((p) => (
                    <TR key={p._id.toString()}>
                      <TD>
                        <p className="font-medium">{p.name}</p>
                        <p className="text-xs text-muted-foreground">{CATEGORY_LABELS[p.category as StorageCategory]}</p>
                        {p.description && <p className="mt-1 max-w-xs text-xs text-muted-foreground">{p.description}</p>}
                      </TD>
                      <TD className="text-sm">{size(p)}</TD>
                      <TD className="text-right tabular-nums">{p.dailyPriceKobo != null ? formatNaira(p.dailyPriceKobo) : "—"}</TD>
                      <TD className="text-right tabular-nums">{p.weeklyPriceKobo != null ? formatNaira(p.weeklyPriceKobo) : "—"}</TD>
                      <TD className="text-right tabular-nums">{p.monthlyPriceKobo != null ? formatNaira(p.monthlyPriceKobo) : "—"}</TD>
                      <TD className="text-right tabular-nums">
                        {available.get(p._id.toString()) ?? 0} / {p.totalUnits}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          </section>

          <div className="grid gap-6 sm:grid-cols-2">
            <section aria-labelledby="location">
              <h2 id="location" className="mb-3 text-xl font-semibold">Location</h2>
              <dl className="space-y-1.5 text-sm">
                <div>
                  <dt className="sr-only">Area</dt>
                  <dd>{location.name} · {location.area}, {location.city}</dd>
                </div>
                {location.landmark && (
                  <div>
                    <dt className="inline text-muted-foreground">Landmark: </dt>
                    <dd className="inline">{location.landmark}</dd>
                  </div>
                )}
                {location.nearbyUniversity && (
                  <div>
                    <dt className="inline text-muted-foreground">Near: </dt>
                    <dd className="inline">{location.nearbyUniversity}</dd>
                  </div>
                )}
              </dl>
              <p className="mt-3 flex gap-2 text-xs text-muted-foreground">
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden /> The exact address is shared with you once your booking is confirmed.
              </p>
            </section>
            <section aria-labelledby="hours">
              <h2 id="hours" className="mb-3 flex items-center gap-2 text-xl font-semibold">
                <Clock className="size-4" aria-hidden /> Opening hours
              </h2>
              {hours.length === 0 ? (
                <p className="text-sm text-muted-foreground">By appointment.</p>
              ) : (
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                  {hours.map((h) => (
                    <div key={h.day} className="contents">
                      <dt className="text-muted-foreground">{DAY_NAMES[h.day]}</dt>
                      <dd>{h.closed || !h.open ? "Closed" : `${h.open} – ${h.close}`}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          </div>

          {(security.length > 0 || listing.rules) && (
            <section aria-labelledby="safety" className="grid gap-6 sm:grid-cols-2">
              {security.length > 0 && (
                <div>
                  <h2 id="safety" className="mb-3 flex items-center gap-2 text-xl font-semibold">
                    <ShieldCheck className="size-4" aria-hidden /> Security &amp; features
                  </h2>
                  <ul className="flex flex-wrap gap-2">
                    {security.map((s) => (
                      <li key={s}>
                        <Badge>{s}</Badge>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {listing.rules && (
                <div>
                  <h2 className="mb-3 text-xl font-semibold">House rules</h2>
                  <p className="whitespace-pre-line text-sm text-muted-foreground">{listing.rules}</p>
                </div>
              )}
            </section>
          )}

          <section aria-labelledby="reviews">
            <h2 id="reviews" className="mb-4 text-xl font-semibold">Reviews</h2>
            {reviews.length === 0 ? (
              <p className="text-sm text-muted-foreground">No reviews yet. Reviews can only be left by customers who completed a booking here.</p>
            ) : (
              <ul className="space-y-4">
                {reviews.map((r) => (
                  <li key={r.id} className="rounded-2xl border border-border/80 bg-card p-5 shadow-soft">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="font-medium">{r.name}</span>
                      <span className="flex items-center gap-1 text-muted-foreground">
                        <Star className="size-3.5 fill-brass text-brass" aria-hidden /> {r.rating}/5 · {formatDate(r.createdAt)}
                      </span>
                    </div>
                    {r.comment && <p className="mt-2 text-sm text-muted-foreground">{r.comment}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside id="book" className="scroll-mt-24 space-y-4 lg:sticky lg:top-24 lg:self-start">
          <Card className="rounded-3xl shadow-lift">
            <CardHeader>
              <CardTitle as="h2" className="text-xl">Book this storage</CardTitle>
              <PriceList listing={listing} />
            </CardHeader>
            <CardContent>
              {plans.length === 0 ? (
                <p className="text-sm text-muted-foreground">This listing has no bookable units right now.</p>
              ) : (
                <BookableCalculator
                  viewer={viewer?.role ?? "anonymous"}
                  listingId={listing._id.toString()}
                  plans={plans.map((p) => ({
                    id: p._id.toString(),
                    name: p.name,
                    kind: p.kind,
                    dailyPriceKobo: p.dailyPriceKobo ?? undefined,
                    weeklyPriceKobo: p.weeklyPriceKobo ?? undefined,
                    monthlyPriceKobo: p.monthlyPriceKobo ?? undefined,
                    availableToday: available.get(p._id.toString()) ?? 0,
                  }))}
                  pickupAvailable={!!listing.pickupAvailable}
                  today={toDateOnly(today)}
                  maxDate={toDateOnly(addDays(today, MAX_ADVANCE_DAYS))}
                  maxDuration={MAX_DURATION}
                />
              )}
            </CardContent>
          </Card>
          <Card className="rounded-3xl">
            <CardContent className="flex gap-4 pt-5 text-sm sm:pt-6">
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-secondary font-display text-lg font-bold text-primary" aria-hidden>
                {provider.displayName.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 space-y-1">
              <p className="flex items-center gap-1.5 font-semibold">
                {provider.displayName} <BadgeCheck className="size-4 text-emerald" aria-label="Verified provider" />
              </p>
              <p className="text-muted-foreground">
                {provider.providerType === "business" ? "Registered business" : "Individual provider"} · Verified by STORESPACE
              </p>
              <p className="text-muted-foreground">On STORESPACE since {formatDate(provider.createdAt)}</p>
              </div>
            </CardContent>
          </Card>
        </aside>
      </div>
      {plans.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border/80 bg-background/92 px-5 pb-[max(0.85rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-12px_32px_-20px_rgb(13_42_31/0.4)] backdrop-blur-xl lg:hidden">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <PriceList listing={listing} />
            </div>
            <a href="#book" className="inline-flex h-11 shrink-0 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-sm active:scale-95">
              Check availability
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
