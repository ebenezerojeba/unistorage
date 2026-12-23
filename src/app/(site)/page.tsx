import Link from "next/link";
import { connection } from "next/server";
import {
  BadgeCheck, Boxes, Camera, CalendarRange, ClipboardCheck, CreditCard, FileText, GraduationCap, House, KeyRound, Lock, Luggage,
  Package, Scale, Search, ShieldCheck, Sofa, Truck, Tv, Wallet, Warehouse, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { HeroSearch } from "@/components/marketplace/hero-search";
import { ListingCard } from "@/components/marketplace/listing-card";
import { formatNaira, splitCommission } from "@/lib/money";
import { getSettings } from "@/modules/admin/settings";
import { featuredListings, liveLocations } from "@/modules/storage/search";
import { CATEGORY_LABELS, type StorageCategory } from "@/modules/storage/constants";
import { formatPercentBps } from "@/lib/utils";

const CATEGORY_ICONS: Record<StorageCategory, LucideIcon> = {
  bags_suitcases: Luggage,
  boxes_cartons: Package,
  furniture: Sofa,
  household: House,
  electronics: Tv,
  documents: FileText,
  student_belongings: GraduationCap,
  mixed: Boxes,
};

const STEPS: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: Search, title: "Find verified storage", body: "Search by area, university or city. Every provider is identity-checked and every listing reviewed before it goes live." },
  { icon: CreditCard, title: "Book and pay securely", body: "Choose days, weeks or months. You see the full price up front and pay through Paystack: in full, or monthly on longer stays." },
  { icon: Truck, title: "Drop off or get a pickup", body: "Bring your belongings yourself, or let us arrange a pickup from your address. Transport is priced separately from storage." },
  { icon: KeyRound, title: "Collect with a one-time code", body: "Every item is checked in with photos. When you're ready, collect with a single-use code only you receive, or have it delivered back." },
];

const REASONS: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: CalendarRange, title: "Store for as long as you need", body: "A weekend, a semester break or a relocation: book by the day, week or month." },
  { icon: Scale, title: "Pay per item or per space", body: "Storing two suitcases? Pay per item. Moving a whole room? Rent a shared or private space. Compare both side by side." },
  { icon: Wallet, title: "Transparent pricing", body: "Prices are calculated by our servers and locked into your booking. No surprise charges at collection." },
  { icon: GraduationCap, title: "Built for students and movers", body: "Storage close to Nigerian universities and busy Lagos neighbourhoods, for students, NYSC members and families on the move." },
];

const TRUST: { icon: LucideIcon; title: string; body: string }[] = [
  { icon: BadgeCheck, title: "Verified providers", body: "Providers submit government ID and proof of address (and CAC registration for businesses). Our team reviews every application." },
  { icon: Camera, title: "Itemised check-in", body: "Each item you store gets its own inventory record with photos, condition notes and who received it." },
  { icon: KeyRound, title: "Protected collection", body: "Belongings are only released with your one-time code or QR code. Codes expire and can't be reused." },
  { icon: Lock, title: "Your data, protected", body: "Payments are handled by Paystack; we never see your card number. Personal data is handled in line with the Nigeria Data Protection Act." },
  { icon: ClipboardCheck, title: "A record of everything", body: "Bookings, payments, check-ins and releases are all logged, so any issue can be traced and resolved." },
  { icon: ShieldCheck, title: "Help when you need it", body: "If something goes wrong you can open a dispute from your dashboard and our team will investigate." },
];

const FAQ: [string, string][] = [
  ["How do I know a storage provider is trustworthy?", "Every provider is verified by our team before they can publish a listing: we check government-issued ID, proof of address and, for businesses, CAC registration. Listings are reviewed separately, and providers are rated by customers after each booking."],
  ["What's the difference between item-based and space-based storage?", "Item-based storage charges per item type, for example per suitcase or per carton, up to a maximum size. Space-based storage rents you an area or volume, either shared with others or private to you. Search lets you filter and compare both."],
  ["How is the price calculated?", "The price is the unit price for your chosen duration (daily, weekly or monthly) multiplied by the number of units and the length of your booking. Pickup and return delivery are shown as separate transport charges. The price is calculated on our servers and saved with your booking, so it can't change afterwards."],
  ["Can I pay monthly?", "Yes. For bookings of two months or more you can pay month by month. Your first payment covers the first month and any transport, and later months are charged automatically to the card you authorised."],
  ["Do I have to take my belongings to the provider?", "No. Where a listing shows pickup, you can ask us to collect your belongings from your address on a preferred date. You can also request return delivery at the end of your booking."],
  ["How do I collect my belongings?", "Request a collection from your dashboard. Once the provider approves it you receive a one-time code (and QR code). The provider must verify that code before releasing anything, and the code expires after use."],
  ["What happens if an item is damaged or missing?", "Each item is photographed and recorded at check-in. If something is damaged or missing, open a dispute from your booking and our team will review the records with you and the provider."],
  ["How do I become a storage provider?", "Create a provider account, complete your profile, upload your verification documents and add bank details for payouts. Once approved, you can list your space and start receiving bookings."],
];

export default async function HomePage() {
  await connection(); // live data from the database: render per request
  const [featured, locations, settings] = await Promise.all([featuredListings(6), liveLocations(), getSettings()]);
  const example = splitCommission(1_000_000, settings.commissionBps);

  return (
    <>
      {/* 2. Hero + 3. Search */}
      <section className="border-b bg-gradient-to-b from-secondary/70 to-background">
        <div className="mx-auto max-w-6xl px-4 pb-14 pt-16 sm:pt-20">
          <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">Your belongings deserve a safe place.</h1>
          <p className="mt-4 max-w-xl text-lg text-muted-foreground">
            Find trusted storage spaces for your bags, boxes, furniture and other belongings. Store for days, weeks or months.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href="/search">Find Storage</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/become-a-provider">Become a Provider</Link>
            </Button>
          </div>
          <div className="mt-10" id="search">
            <h2 className="sr-only">Search storage</h2>
            <HeroSearch locations={locations} />
          </div>
        </div>
      </section>

      {/* 4. How it works */}
      <section id="how-it-works" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16">
        <SectionHeading eyebrow="How STORESPACE works" title="Storage in four simple steps" />
        <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-xl border bg-card p-5">
              <div className="flex items-center gap-3">
                <span className="flex size-9 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{i + 1}</span>
                <s.icon className="size-5 text-primary" aria-hidden />
              </div>
              <h3 className="mt-4 font-semibold">{s.title}</h3>
              <p className="mt-1.5 text-sm text-muted-foreground">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* 5. Categories */}
      <section className="border-y bg-card">
        <div className="mx-auto max-w-6xl px-4 py-16">
          <SectionHeading eyebrow="Storage categories" title="What do you need to store?" />
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(Object.keys(CATEGORY_LABELS) as StorageCategory[]).map((c) => {
              const Icon = CATEGORY_ICONS[c];
              return (
                <li key={c}>
                  <Link href={`/search?category=${c}`} className="flex h-full items-center gap-3 rounded-lg border bg-background p-4 text-sm font-medium hover:border-primary hover:text-primary">
                    <Icon className="size-5 shrink-0 text-primary" aria-hidden />
                    {CATEGORY_LABELS[c]}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* 6. Featured */}
      <section className="mx-auto max-w-6xl px-4 py-16">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <SectionHeading eyebrow="Featured storage locations" title="Verified spaces with room available" className="mb-0" />
          {featured.length > 0 && (
            <Button asChild variant="outline">
              <Link href="/search">View all storage</Link>
            </Button>
          )}
        </div>
        <div className="mt-8">
          {featured.length > 0 ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {featured.map((l) => (
                <ListingCard key={l.id} listing={l} />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={Warehouse}
              title="New storage spaces are being verified"
              description="Our first providers are going through verification. Check back soon, or list your own space."
              action={
                <Button asChild>
                  <Link href="/become-a-provider">Become a provider</Link>
                </Button>
              }
            />
          )}
        </div>
      </section>

      {/* 7. Why choose */}
      <section className="border-y bg-card">
        <div className="mx-auto max-w-6xl px-4 py-16">
          <SectionHeading eyebrow="Why choose STORESPACE" title="Flexible storage, without the guesswork" />
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {REASONS.map((r) => (
              <Feature key={r.title} {...r} />
            ))}
          </div>
        </div>
      </section>

      {/* 8. Become a provider */}
      <section className="mx-auto max-w-6xl px-4 py-16">
        <div className="grid items-center gap-8 rounded-2xl bg-primary px-6 py-10 text-primary-foreground sm:px-10 md:grid-cols-[3fr_2fr]">
          <div>
            <p className="text-sm font-medium uppercase tracking-wide text-primary-foreground/70">Become a storage provider</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight">Earn from the space you already have</h2>
            <p className="mt-3 max-w-lg text-primary-foreground/85">
              Spare room, warehouse, shop store or hostel space: list it on STORESPACE, set your own prices and receive bookings from verified customers.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Button asChild size="lg" variant="secondary">
                <Link href="/register?role=provider">Start your application</Link>
              </Button>
              <Button asChild size="lg" variant="ghost" className="text-primary-foreground hover:bg-white/10 hover:text-primary-foreground">
                <Link href="/become-a-provider">How it works for providers</Link>
              </Button>
            </div>
          </div>
          <dl className="rounded-xl bg-white/10 p-6">
            <dt className="text-sm text-primary-foreground/80">On a {formatNaira(1_000_000)} booking, you earn</dt>
            <dd className="mt-1 text-4xl font-semibold">{formatNaira(example.providerEarningKobo)}</dd>
            <dd className="mt-2 text-sm text-primary-foreground/80">
              STORESPACE keeps a {formatPercentBps(settings.commissionBps)} service commission ({formatNaira(example.commissionKobo)}) on storage. Transport fees are separate.
            </dd>
          </dl>
        </div>
      </section>

      {/* 9. Safety and trust */}
      <section className="border-y bg-card">
        <div className="mx-auto max-w-6xl px-4 py-16">
          <SectionHeading eyebrow="Safety and trust" title="How we keep your belongings safe" />
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {TRUST.map((t) => (
              <Feature key={t.title} {...t} />
            ))}
          </div>
        </div>
      </section>

      {/* 10. FAQ */}
      <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 px-4 py-16">
        <SectionHeading eyebrow="Frequently asked questions" title="Questions, answered" />
        <div className="divide-y rounded-xl border bg-card">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group p-5 [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium">
                {q}
                <span aria-hidden className="text-xl leading-none text-muted-foreground transition-transform group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="mt-3 text-sm text-muted-foreground">{a}</p>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}

function SectionHeading({ eyebrow, title, className = "mb-8" }: { eyebrow: string; title: string; className?: string }) {
  return (
    <div className={className}>
      <p className="text-sm font-medium uppercase tracking-wide text-primary">{eyebrow}</p>
      <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h2>
    </div>
  );
}

function Feature({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <div>
      <div className="flex size-10 items-center justify-center rounded-lg bg-secondary text-primary">
        <Icon className="size-5" aria-hidden />
      </div>
      <h3 className="mt-4 font-semibold">{title}</h3>
      <p className="mt-1.5 text-sm text-muted-foreground">{body}</p>
    </div>
  );
}
